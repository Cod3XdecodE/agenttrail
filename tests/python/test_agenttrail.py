"""
Validation de bout en bout d'AgentTrail en Python (bibliothèque standard uniquement).

Lance le serveur compilé (dist/) sur un port libre avec une base temporaire, puis vérifie
l'API HTTP réelle : importation, doublons, statistiques, recherche, fichiers, commandes,
exports, masquage des secrets, sécurité et pages de l'interface.

Les chiffres renvoyés par AgentTrail sont recoupés avec un comptage indépendant
effectué ici directement sur les fichiers JSONL.

Utilisation :
    npm run build
    python3 -m unittest discover -s tests/python -v
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import tempfile
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "tests" / "fixtures" / "claude-code-sample.jsonl"
CODEX_FIXTURE = ROOT / "tests" / "fixtures" / "codex-sample.jsonl"
AIDER_FIXTURE = ROOT / "tests" / "fixtures" / "aider-sample.chat.history.md"
SERVER = ROOT / "dist" / "server" / "server" / "index.js"
SECRET = "sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
LOCAL_DIR = Path(os.environ.get("CLAUDE_CONFIG_DIR", Path.home() / ".claude")) / "projects"


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Api:
    def __init__(self, port: int):
        self.base = f"http://127.0.0.1:{port}"

    def request(self, method: str, path: str, body: bytes | None = None, headers: dict | None = None):
        req = urllib.request.Request(self.base + path, data=body, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                return res.status, dict(res.headers), res.read()
        except urllib.error.HTTPError as err:
            with err:
                return err.code, dict(err.headers), err.read()

    def json(self, method: str, path: str, payload=None, headers: dict | None = None):
        h = dict(headers or {})
        body = None
        if payload is not None:
            body = json.dumps(payload).encode()
            h["Content-Type"] = "application/json"
        status, _, raw = self.request(method, path, body, h)
        return status, (json.loads(raw) if raw else None)

    def get(self, path: str):
        return self.json("GET", path)[1]

    def upload(self, text: str, name: str = "session.jsonl"):
        return self.json_raw("POST", "/api/import", text.encode(), {"Content-Type": "application/x-ndjson", "X-File-Name": urllib.parse.quote(name)})

    def json_raw(self, method, path, body, headers):
        status, _, raw = self.request(method, path, body, headers)
        return status, json.loads(raw)


# ───────────────────────── Comptage indépendant ─────────────────────────


def independent_counts(text: str) -> dict:
    """Recompte, sans le code d'AgentTrail, ce qu'un fichier Claude Code contient."""
    bash, writes, edits, users, errors = 0, 0, 0, 0, 0
    sessions = set()
    failed_ids = set()
    file_tools = {}
    for line in text.splitlines():
        try:
            o = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(o, dict):
            continue
        if o.get("type") in ("user", "assistant") and o.get("sessionId"):
            sessions.add(o["sessionId"])
        msg = o.get("message") if isinstance(o.get("message"), dict) else {}
        content = msg.get("content")
        if o.get("type") == "assistant" and isinstance(content, list):
            for b in content:
                if isinstance(b, dict) and b.get("type") == "tool_use":
                    if b.get("name") == "Bash":
                        bash += 1
                    elif b.get("name") in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
                        file_tools[b.get("id")] = b.get("name")
        if o.get("type") == "user":
            if isinstance(content, str) and content.strip() and not o.get("isMeta") and "<command-name>" not in content and not content.lstrip().startswith(("<local-command-", "[Request interrupted")):
                users += 1
            if isinstance(content, list):
                for b in content:
                    if isinstance(b, dict) and b.get("type") == "tool_result" and b.get("is_error") is True:
                        errors += 1
                        failed_ids.add(b.get("tool_use_id"))
    for tid, name in file_tools.items():
        if tid in failed_ids:
            continue
        if name == "Write":
            writes += 1
        else:
            edits += 1
    return {"sessions": len(sessions), "bash": bash, "file_ops": writes + edits, "users": users, "tool_errors": errors}


# ───────────────────────── Tests ─────────────────────────


class AgentTrailTest(unittest.TestCase):
    proc: subprocess.Popen
    api: Api
    tmp: tempfile.TemporaryDirectory

    @classmethod
    def setUpClass(cls):
        if not SERVER.exists():
            raise unittest.SkipTest("Serveur non compilé : lancez d'abord « npm run build ».")
        cls.tmp = tempfile.TemporaryDirectory(prefix="agenttrail-py-")
        port = free_port()
        env = {**os.environ, "AGENTTRAIL_PORT": str(port), "AGENTTRAIL_DB": os.path.join(cls.tmp.name, "test.sqlite"), "AGENTTRAIL_WATCH_INTERVAL_MS": "300"}
        cls.proc = subprocess.Popen(["node", str(SERVER)], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.api = Api(port)
        for _ in range(100):
            try:
                if cls.api.get("/api/health")["ok"]:
                    break
            except (urllib.error.URLError, ConnectionError, OSError):
                time.sleep(0.1)
        else:
            cls.proc.kill()
            raise RuntimeError("Le serveur AgentTrail n'a pas démarré.")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=10)
        cls.tmp.cleanup()

    def setUp(self):
        # Dossier Codex isolé : les vraies sessions Codex de la machine ne faussent pas les tests.
        self.api.json("PUT", "/api/settings", {"claudeProjectsDir": "", "codexSessionsDir": os.path.join(self.tmp.name, "codex-vide", "sessions"), "maxImportMb": 50, "watchEnabled": False})
        self.api.json("DELETE", "/api/data")

    # ── Démarrage, sécurité

    def test_01_health_and_security_headers(self):
        status, headers, raw = self.api.request("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(json.loads(raw)["database"])
        self.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(headers.get("X-Frame-Options"), "DENY")
        self.assertIn("default-src 'self'", headers.get("Content-Security-Policy", ""))
        self.assertNotIn("X-Powered-By", headers)

    def test_02_rejects_foreign_host_and_origin(self):
        status, _, _ = self.api.request("GET", "/api/health", headers={"Host": "attaquant.example"})
        self.assertEqual(status, 403)
        status, _ = self.api.json("POST", "/api/demo", headers={"Origin": "https://attaquant.example"})
        self.assertEqual(status, 403)

    def test_03_server_listens_on_loopback_only(self):
        port = int(self.api.base.rsplit(":", 1)[1])
        out = subprocess.run(["ss", "-ltnH", f"sport = :{port}"], capture_output=True, text=True).stdout
        local_addresses = [line.split()[3] for line in out.splitlines() if line.strip()]
        self.assertEqual(local_addresses, [f"127.0.0.1:{port}"])

    # ── Interface

    def test_04_spa_pages_served(self):
        for path in ["/", "/sessions", "/chronologie", "/fichiers", "/commandes", "/analyses", "/parametres"]:
            status, headers, raw = self.api.request("GET", path)
            self.assertEqual(status, 200, path)
            self.assertIn("text/html", headers.get("Content-Type", ""))
            self.assertIn(b'<html lang="fr">', raw)
        status, _, raw = self.api.request("GET", "/api/inexistant")
        self.assertEqual(status, 404)
        self.assertIn("introuvable", json.loads(raw)["error"])

    # ── État vide

    def test_05_empty_state(self):
        o = self.api.get("/api/stats/overview")
        self.assertEqual((o["sessions"], o["events"], o["commands"]), (0, 0, 0))
        self.assertIsNone(o["avgDurationMs"])
        self.assertEqual(self.api.get("/api/sessions"), [])
        self.assertEqual(self.api.get("/api/commands")["total"], 0)

    # ── Importation

    def test_10_import_matches_independent_count(self):
        text = FIXTURE.read_text()
        expected = independent_counts(text)
        status, r = self.api.upload(text, "mon fichier.jsonl")
        self.assertEqual(status, 200)
        self.assertEqual(r["fileName"], "mon fichier.jsonl")
        self.assertEqual(r["status"], "partial")
        self.assertEqual(r["sessionsCount"], expected["sessions"])
        self.assertEqual(r["warnings"][0]["line"], 14)

        o = self.api.get("/api/stats/overview")
        self.assertEqual(o["commands"], expected["bash"])
        self.assertEqual(o["sessions"], expected["sessions"])
        cats = {c["category"]: c["count"] for c in o["categoryBreakdown"]}
        self.assertEqual(cats["user_message"], expected["users"])
        self.assertEqual(cats["command"], expected["bash"])
        # Erreurs = résultats d'outils en échec + 1 erreur système dans le fichier d'exemple.
        self.assertEqual(o["errors"], expected["tool_errors"] + 1)
        file_events = cats.get("file_create", 0) + cats.get("file_edit", 0)
        self.assertEqual(file_events, expected["file_ops"] + 1)  # +1 : l'Edit en échec reste un événement

    def test_11_duplicate_and_invalid_files(self):
        text = FIXTURE.read_text()
        self.api.upload(text)
        status, dup = self.api.upload(text, "copie.jsonl")
        self.assertEqual(dup["status"], "duplicate")
        self.assertEqual(self.api.get("/api/stats/overview")["events"], 24)
        status, bad = self.api.upload('{"autre":"format"}\n', "autre.jsonl")
        self.assertEqual(status, 422)
        self.assertIn("Format non reconnu", bad["error"])
        status, empty = self.api.upload("   \n", "vide.jsonl")
        self.assertEqual(status, 422)
        self.assertIn("vide", empty["error"])
        status, _, raw = self.api.request("POST", "/api/import", b"abc\x00def", {"Content-Type": "application/x-ndjson"})
        self.assertEqual(status, 400)
        imports = self.api.get("/api/imports")
        self.assertEqual([i["status"] for i in imports[:3]], ["failed", "failed", "duplicate"])

    def test_12_size_limit(self):
        """Taille annoncée au-delà de la limite : refus immédiat, avant tout envoi du contenu.

        Le corps n'est pas envoyé : le serveur répond 413 sans l'attendre et peut fermer la
        connexion, ce qui ferait échouer au hasard un client encore en train d'envoyer 1 Mo.
        """
        import http.client

        self.api.json("PUT", "/api/settings", {"maxImportMb": 1})
        host, port = urllib.parse.urlsplit(self.api.base).netloc.split(":")
        conn = http.client.HTTPConnection(host, int(port), timeout=30)
        try:
            conn.putrequest("POST", "/api/import")
            conn.putheader("Content-Type", "application/x-ndjson")
            conn.putheader("X-File-Name", "gros.jsonl")
            conn.putheader("Content-Length", str(1024 * 1024 + 1))
            conn.endheaders()
            res = conn.getresponse()
            body = json.loads(res.read())
        finally:
            conn.close()
        self.assertEqual(res.status, 413)
        self.assertIn("trop volumineux", body["error"])
        self.assertEqual(self.api.get("/api/health")["sessions"], 0)

    def test_13_growing_session_is_merged(self):
        lines = FIXTURE.read_text().splitlines()
        _, first = self.api.upload("\n".join(lines[:10]))
        _, second = self.api.upload("\n".join(lines))
        self.assertEqual(second["status"], "partial")
        self.assertEqual(first["newEventsCount"] + second["newEventsCount"], 24)
        self.assertEqual(len(self.api.get("/api/sessions")), 1)

    # ── Consultation

    def test_14_codex_session_matches_independent_count(self):
        """Import d'une session Codex CLI, recomptée sans le code d'AgentTrail."""
        text = CODEX_FIXTURE.read_text()
        meta, users, calls, exits = None, 0, 0, {}
        call_ids = {}
        for line in text.splitlines():
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                continue
            p = e["payload"]
            if e["type"] == "session_meta" and meta is None:
                meta = p
            if e["type"] != "response_item":
                continue
            if p["type"] == "message" and p["role"] == "user":
                t = p["content"][0]["text"].strip()
                if not t.startswith("<") and not t.startswith("# AGENTS.md"):
                    users += 1
            if p["type"] in ("function_call", "local_shell_call"):
                if p["type"] == "local_shell_call":
                    cmd = " ".join(p["action"]["command"])
                else:
                    args = json.loads(p["arguments"])
                    if p["name"] == "exec_command":
                        cmd = args["cmd"]
                    elif p["name"] == "shell_command":
                        cmd = args["command"]
                    elif p["name"] == "shell":
                        argv = args["command"]
                        cmd = argv[2] if argv[:2] == ["bash", "-lc"] else " ".join(argv)
                    else:
                        cmd = None
                if cmd is not None:
                    calls += 1
                    call_ids[p["call_id"]] = cmd
            if p["type"] == "function_call_output" and p["call_id"] in call_ids:
                out, cmd = p["output"], call_ids[p["call_id"]]
                for l in out.splitlines():
                    for prefix in ("Exit code: ", "Process exited with code "):
                        if l.startswith(prefix):
                            exits[cmd] = int(l[len(prefix):])
                if out.startswith("{"):
                    exits[cmd] = json.loads(out)["metadata"]["exit_code"]
        status, r = self.api.upload(text, "rollout-2026-03-02T10-00-00-0199a1b2.jsonl")
        self.assertEqual(status, 200)
        self.assertEqual(r["status"], "partial")
        sessions = self.api.get("/api/sessions")
        self.assertEqual(len(sessions), 1)
        s = sessions[0]
        self.assertEqual(s["id"], "codex:" + meta["id"])
        self.assertEqual(s["adapter"], "codex")
        self.assertEqual(s["projectPath"], meta["cwd"])
        self.assertEqual(s["gitBranch"], meta["git"]["branch"])
        o = self.api.get("/api/stats/overview")
        cats = {c["category"]: c["count"] for c in o["categoryBreakdown"]}
        self.assertEqual(cats["user_message"], users)
        self.assertEqual(o["commands"], calls)
        c = self.api.get("/api/commands")
        got = {x["command"]: x["exitCode"] for x in c["items"] if x["exitCode"] is not None}
        self.assertEqual(got, exits)
        self.assertEqual(c["total"], calls)
        # Jetons : dernier total cumulé réel de Codex, entrée hors cache = input − cached.
        totals = [json.loads(l)["payload"]["info"]["total_token_usage"] for l in text.splitlines()
                  if '"token_count"' in l and json.loads(l)["payload"].get("info")]
        real = [x for x in totals if x["input_tokens"] or x["output_tokens"]][-1]
        self.assertEqual(s["tokens"], {"input": real["input_tokens"] - real["cached_input_tokens"], "output": real["output_tokens"],
                                       "cacheRead": real["cached_input_tokens"], "cacheWrite": real.get("cache_write_input_tokens", 0),
                                       "reasoning": real["reasoning_output_tokens"]})
        files = self.api.get("/api/files")
        self.assertEqual(sorted(f["path"] for f in files), [
            "/home/dev/projet/src/index.js", "/home/dev/projet/src/old.js", "/home/dev/projet/src/tri.js"])

    def test_20_session_timeline_and_details(self):
        self.api.upload(FIXTURE.read_text())
        sessions = self.api.get("/api/sessions")
        s = sessions[0]
        self.assertEqual(s["title"], "Fonction de tri")
        self.assertEqual(s["durationMs"], 100_000)
        sid = urllib.parse.quote(s["id"], safe="")
        events = self.api.get(f"/api/sessions/{sid}/events")
        self.assertEqual(len(events), 24)
        stamps = [e["timestamp"] for e in events]
        self.assertEqual(stamps, sorted(stamps))
        one = self.api.get(f"/api/events/{events[3]['id']}")
        self.assertEqual(one["id"], events[3]["id"])
        self.assertNotIn("secret interne", json.dumps(events))

    def test_21_files_and_diffs(self):
        self.api.upload(FIXTURE.read_text())
        files = self.api.get("/api/files")
        self.assertEqual({f["path"] for f in files}, {"/home/dev/projet/src/tri.ts", "/home/dev/projet/src/index.ts", "/home/dev/projet/tmp/cache.json"})
        created = self.api.get("/api/files?operation=create")
        self.assertEqual([f["path"] for f in created], ["/home/dev/projet/src/tri.ts"])
        acts = self.api.get("/api/files/activities?path=" + urllib.parse.quote("/home/dev/projet/src/index.ts"))
        self.assertEqual(acts[0]["diff"]["kind"], "patch")
        self.assertIn("+export { tri } from './tri'", acts[0]["diff"]["hunks"][0]["lines"])
        deleted = self.api.get("/api/files/activities?path=" + urllib.parse.quote("/home/dev/projet/tmp/cache.json"))
        self.assertIsNone(deleted[0]["diff"])  # aucun contenu inventé

    def test_22_commands(self):
        self.api.upload(FIXTURE.read_text())
        c = self.api.get("/api/commands")
        self.assertEqual(c["total"], 4)
        by = {x["command"]: x for x in c["items"]}
        self.assertEqual(by["npm test"]["exitCode"], 1)
        self.assertTrue(by["npm test"]["isError"])
        self.assertIsNone(by["ls src"]["exitCode"])
        self.assertEqual(by["ls src"]["durationMs"], 2500)
        self.assertIsNone(by["sleep 100"]["isError"])
        self.assertEqual(self.api.get("/api/commands?status=error")["total"], 1)
        self.assertEqual(self.api.get("/api/commands?q=npm")["total"], 1)
        page = self.api.get("/api/commands?limit=2&offset=2")
        self.assertEqual(len(page["items"]), 2)

    def test_23_global_search(self):
        self.api.upload(FIXTURE.read_text())
        r = self.api.get("/api/search?q=tri")
        self.assertGreaterEqual(len(r["sessions"]), 1)
        self.assertGreaterEqual(len(r["files"]), 1)
        self.assertGreaterEqual(len(r["messages"]), 1)
        self.assertEqual(len(self.api.get("/api/search?q=npm%20test")["commands"]), 1)
        self.assertEqual(self.api.get("/api/search?q=a")["sessions"], [])  # minimum 2 caractères
        self.assertEqual(self.api.get("/api/search?q=%25%25")["sessions"], [])

    def test_24_full_text_search_fts5(self):
        """Recherche FTS5 : casse et accents ignorés, syntaxe FTS5 jamais interprétée."""
        from urllib.parse import quote
        self.api.upload(FIXTURE.read_text())
        lines = []
        for l in FIXTURE.read_text().splitlines():
            try:
                lines.append(json.loads(l))
            except ValueError:
                pass  # ligne volontairement invalide de la fixture
        lines = [d for d in lines if isinstance(d, dict)]
        # Recomptage indépendant des commandes Bash contenant « src » (insensible à la casse).
        expected = sum(
            1
            for d in lines
            for b in (d.get("message", {}).get("content") or [])
            if isinstance(b, dict) and b.get("type") == "tool_use" and b.get("name") == "Bash"
            and "src" in str(b.get("input", {}).get("command", "")).lower()
        )
        self.assertGreater(expected, 0)
        self.assertEqual(self.api.get("/api/commands?q=SRC")["total"], expected)
        self.assertEqual(
            len(self.api.get("/api/search?q=" + quote("ECRITURE"))["events"]),
            len(self.api.get("/api/search?q=" + quote("écriture"))["events"]),
        )
        for q in ['"', 'tri" OR "x', "NOT tri", "tri*", "(src", "summary : x", "NEAR(a b)"]:
            status, _ = self.api.json("GET", "/api/search?q=" + quote(q))
            self.assertEqual(status, 200, q)

    def test_24_analytics_periods(self):
        self.api.upload(FIXTURE.read_text())  # données de mars 2026
        all_ = self.api.get("/api/stats/analytics?period=all")
        self.assertEqual(all_["events"], 24)
        self.assertAlmostEqual(all_["errorRate"], 3 / 24)
        self.assertEqual(all_["topFiles"][0], {"path": "/home/dev/projet/src/tri.ts", "count": 2})
        for p in ("24h", "7d", "30d"):
            self.assertIn("events", self.api.get(f"/api/stats/analytics?period={p}"))
        status, _ = self.api.json("GET", "/api/stats/analytics?period=1an")
        self.assertEqual(status, 400)

    # ── Exportation et confidentialité

    def test_30_exports_are_redacted(self):
        self.api.upload(FIXTURE.read_text())
        sid = urllib.parse.quote(self.api.get("/api/sessions")[0]["id"], safe="")
        preview = self.api.get(f"/api/export/{sid}/preview")
        self.assertEqual([f["label"] for f in preview], ["Clé API Anthropic"])
        self.assertNotIn(SECRET, json.dumps(preview))
        for fmt, ctype in (("json", "application/json"), ("md", "text/markdown"), ("html", "text/html")):
            status, headers, raw = self.api.request("GET", f"/api/export/{sid}/{fmt}")
            self.assertEqual(status, 200)
            self.assertIn(ctype, headers["Content-Type"])
            self.assertIn("attachment", headers["Content-Disposition"])
            text = raw.decode()
            self.assertNotIn(SECRET, text, fmt)
            self.assertIn("[MASQUÉ]", text, fmt)
        bundle = json.loads(self.api.request("GET", f"/api/export/{sid}/json")[2])
        self.assertEqual(len(bundle["events"]), 24)

    def test_31_html_report_is_standalone_and_escaped(self):
        self.api.upload(FIXTURE.read_text())
        sid = urllib.parse.quote(self.api.get("/api/sessions")[0]["id"], safe="")
        html = self.api.request("GET", f"/api/export/{sid}/html")[2].decode()
        self.assertNotIn("<script", html)
        self.assertIn("&lt;script&gt;", html)
        self.assertNotRegex(html, r'(src|href)="https?://')
        for section in ("Résumé", "Statistiques", "Activité des fichiers", "Chronologie"):
            self.assertIn(section, html)

    def test_32_csv_statistics(self):
        self.api.upload(FIXTURE.read_text())
        status, headers, raw = self.api.request("GET", "/api/export/stats.csv")
        self.assertEqual(status, 200)
        rows = raw.decode("utf-8-sig").strip().split("\r\n")
        self.assertEqual(rows[0].split(",")[:3], ["id", "titre", "agent"])
        self.assertEqual(len(rows), 2)

    def test_33_no_command_execution_endpoint(self):
        marker = Path(self.tmp.name) / "ne-doit-pas-exister"
        line = json.dumps({"type": "assistant", "sessionId": "exec-test", "uuid": "z1", "timestamp": "2026-01-01T00:00:00Z",
                           "message": {"role": "assistant", "content": [{"type": "tool_use", "id": "t", "name": "Bash", "input": {"command": f"touch {marker}"}}]}})
        self.api.upload(line + "\n")
        for path in ("/api/commands/run", "/api/exec", "/api/commands/execute"):
            self.assertEqual(self.api.json("POST", path)[0], 404)
        self.api.get("/api/commands")
        self.assertFalse(marker.exists(), "Une commande importée a été exécutée !")

    # ── Découverte locale et chemins malveillants

    def test_40_path_traversal_blocked(self):
        with tempfile.TemporaryDirectory() as d:
            projects = Path(d) / "projects" / "-tmp-demo"
            projects.mkdir(parents=True)
            (projects / "s.jsonl").write_text(FIXTURE.read_text())
            (Path(d) / "hors.jsonl").write_text(FIXTURE.read_text())
            os.symlink(Path(d) / "hors.jsonl", projects / "lien.jsonl")
            self.api.json("PUT", "/api/settings", {"claudeProjectsDir": str(Path(d) / "projects")})
            found = self.api.get("/api/discover")
            # Les liens symboliques ne sont pas proposés par la découverte.
            self.assertEqual([f["fileName"] for f in found["files"] if f["agent"] == "claude-code"], ["s.jsonl"])
            evil = ["../hors.jsonl", str(Path(d) / "hors.jsonl"), "/etc/passwd", "../../../../etc/shadow", str(projects / "lien.jsonl"), str(projects)]
            _, res = self.api.json("POST", "/api/discover/import", {"paths": evil})
            self.assertEqual([r["status"] for r in res], ["failed"] * len(evil))
            self.assertEqual(self.api.get("/api/stats/overview")["sessions"], 0)
            _, ok = self.api.json("POST", "/api/discover/import", {"paths": [str(projects / "s.jsonl")]})
            self.assertEqual(ok[0]["status"], "partial")

    def test_43_folder_watch_auto_import(self):
        """Surveillance : vrai serveur, vrai fichier écrit puis complété dans le dossier surveillé."""
        import time

        def wait_for(cond, timeout=10.0):
            end = time.monotonic() + timeout
            while time.monotonic() < end:
                if cond():
                    return True
                time.sleep(0.1)
            return False

        lines = [l for l in FIXTURE.read_text().splitlines() if l.strip()]
        with tempfile.TemporaryDirectory() as d:
            projects = Path(d) / "projects" / "-home-dev-projet"
            projects.mkdir(parents=True)
            self.api.json("PUT", "/api/settings", {"claudeProjectsDir": str(Path(d) / "projects"), "watchEnabled": True})
            self.assertTrue(wait_for(lambda: self.api.get("/api/health")["watch"]["lastCheckAt"] is not None))
            before = self.api.get("/api/health")["watch"]["importedFiles"]
            f = projects / "sess-0001.jsonl"
            f.write_text("\n".join(lines[:8]) + "\n")  # une session démarre…
            self.assertTrue(wait_for(lambda: self.api.get("/api/sessions") != []), "session non importée automatiquement")
            partial = self.api.get("/api/sessions")[0]["eventsCount"]
            time.sleep(0.05)
            f.write_text("\n".join(lines) + "\n")  # …et continue
            os.utime(f, (time.time() + 5, time.time() + 5))
            self.assertTrue(wait_for(lambda: self.api.get("/api/sessions")[0]["eventsCount"] > partial))
            # Recomptage indépendant : l'import automatique final égale un import manuel du fichier complet.
            auto = self.api.get("/api/sessions")[0]
            self.api.json("PUT", "/api/settings", {"watchEnabled": False})
            self.api.json("DELETE", "/api/data")
            self.api.upload(FIXTURE.read_text())
            manual = self.api.get("/api/sessions")[0]
            for k in ("eventsCount", "commandsCount", "filesCount", "errorsCount"):
                self.assertEqual(auto[k], manual[k], k)
            self.assertGreater(self.api.get("/api/health")["watch"]["importedFiles"], before)
            self.assertIsNone(self.api.get("/api/health")["watch"]["lastError"])

    def test_15_aider_history_matches_independent_count(self):
        """Historique Aider (Markdown) : recomptage indépendant des sessions, commandes et fichiers."""
        import re

        text = AIDER_FIXTURE.read_text()
        headers = re.findall(r"^# aider chat started at (\d{4}-\d\d-\d\d) (\d\d):(\d\d):(\d\d)$", text, re.M)
        sessions = re.split(r"^# aider chat started at .*$", text, flags=re.M)[1:]
        expected = []
        for (d, hh, mm, ss), body in zip(headers, sessions):
            lines = body.split("\n")
            user = [l[5:-2] for l in lines if l.startswith("#### ") and l.endswith("  ")]
            cmds = [l[len("> Running "):-2] for l in lines if l.startswith("> Running ") and l.endswith("  ")]
            cmds += [u[5:] if u.startswith("/run ") else u[1:] for u in user if u.startswith("/run ") or u.startswith("!")]
            edits = [l for l in lines if l.startswith("> Applied edit to ") and l.endswith("  ")]
            expected.append((f"aider:aider-{d}T{hh}-{mm}-{ss}", len(cmds), len(edits)))
        self.assertEqual(len(expected), 2)
        status, rec = self.api.upload(text, ".aider.chat.history.md")
        self.assertEqual(status, 200, rec)
        self.assertEqual(rec["sessionsCount"], 2)
        got = sorted((s["id"], s["commandsCount"], s["filesCount"]) for s in self.api.get("/api/sessions"))
        # filesCount compte les fichiers distincts : on le recoupe à part.
        self.assertEqual([(i, c) for i, c, _ in got], sorted((i, c) for i, c, _ in expected))
        for sid, _, n_edits in expected:
            acts = self.api.get(f"/api/sessions/{urllib.parse.quote(sid)}/events")
            self.assertEqual(sum(1 for e in acts if e["category"] == "file_edit"), n_edits)
        self.assertIsNone(self.api.get("/api/sessions")[0]["tokens"])

    def test_42_codex_local_discovery(self):
        """Arborescence Codex (sessions/AAAA/MM/JJ et archived_sessions), liens et chemins hors dossier."""
        thread = "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"
        with tempfile.TemporaryDirectory() as d:
            home = Path(d) / "codex"
            day = home / "sessions" / "2026" / "03" / "02"
            day.mkdir(parents=True)
            archived = home / "archived_sessions"
            archived.mkdir()
            text = CODEX_FIXTURE.read_text()
            (day / f"rollout-2026-03-02T10-00-00-{thread}.jsonl").write_text(text)
            other = "0199a1b2-9999-7e5f-8a9b-0c1d2e3f4a5b"
            (archived / f"rollout-2026-01-01T09-00-00-{other}.jsonl").write_text(text.replace(thread, other))
            (home / "history.jsonl").write_text("{}\n")
            os.symlink(home / "history.jsonl", day / "rollout-2026-03-02T11-00-00-0199a1b2-8888-7e5f-8a9b-0c1d2e3f4a5b.jsonl")
            self.api.json("PUT", "/api/settings", {"codexSessionsDir": str(home / "sessions")})
            found = [f for f in self.api.get("/api/discover")["files"] if f["agent"] == "codex"]
            self.assertEqual(sorted(f["fileName"] for f in found), sorted([
                f"rollout-2026-01-01T09-00-00-{other}.jsonl", f"rollout-2026-03-02T10-00-00-{thread}.jsonl"]))
            self.assertTrue(all(f["project"] == "/home/dev/projet" for f in found))
            evil = [str(home / "history.jsonl"), str(home / "sessions" / ".." / "history.jsonl"),
                    str(day / "rollout-2026-03-02T11-00-00-0199a1b2-8888-7e5f-8a9b-0c1d2e3f4a5b.jsonl"), "/etc/passwd"]
            _, res = self.api.json("POST", "/api/discover/import", {"paths": evil})
            self.assertEqual([r["status"] for r in res], ["failed"] * len(evil))
            _, ok = self.api.json("POST", "/api/discover/import", {"paths": [f["path"] for f in found]})
            self.assertEqual([r["status"] for r in ok], ["partial", "partial"])
            ids = sorted(s["id"] for s in self.api.get("/api/sessions"))
            self.assertEqual(ids, sorted([f"codex:{thread}", f"codex:{other}"]))
            again = [f for f in self.api.get("/api/discover")["files"] if f["agent"] == "codex"]
            self.assertTrue(all(f["imported"] for f in again))

    def test_41_real_local_claude_code_sessions(self):
        """Importe les vraies sessions Claude Code de cette machine et recoupe les chiffres."""
        files = sorted(LOCAL_DIR.glob("*/*.jsonl")) if LOCAL_DIR.exists() else []
        if not files:
            self.skipTest(f"Aucune session Claude Code dans {LOCAL_DIR}")
        found = self.api.get("/api/discover")
        self.assertEqual(len([f for f in found["files"] if f["agent"] == "claude-code"]), len(files))
        texts = {str(f): f.read_text(errors="replace") for f in files}
        _, results = self.api.json("POST", "/api/discover/import", {"paths": list(texts)})
        # Les transcriptions de sous-agents sont importées avec leur session : on les recompte aussi.
        subs = sorted(LOCAL_DIR.glob("*/*/subagents/agent-*.jsonl"))
        self.assertEqual(sum(r.get("subagents", 0) for r in results), len(subs))
        texts.update({str(f): f.read_text(errors="replace") for f in subs})
        for r in results:
            self.assertIn(r["status"], ("success", "partial", "duplicate"), r)
        expected_bash = 0
        expected_sessions = set()
        for t in texts.values():
            c = independent_counts(t)
            expected_bash += c["bash"]
        for t in texts.values():
            for line in t.splitlines():
                try:
                    o = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(o, dict) and o.get("type") in ("user", "assistant") and o.get("sessionId"):
                    expected_sessions.add(o["sessionId"])
        o = self.api.get("/api/stats/overview")
        # La session en cours peut avoir grandi entre la lecture et l'import : on tolère qu'il y en ait plus.
        self.assertGreaterEqual(o["commands"], expected_bash)
        self.assertLessEqual(o["commands"] - expected_bash, 20)
        self.assertEqual(o["sessions"], len(expected_sessions))
        # Jetons : chaque message (message.id) compté une fois, recompté sans AgentTrail.
        usage = {}
        for t in texts.values():
            for line in t.splitlines():
                try:
                    e = json.loads(line)
                except json.JSONDecodeError:
                    continue
                m = e.get("message") if isinstance(e, dict) and e.get("type") == "assistant" else None
                if isinstance(m, dict) and isinstance(m.get("usage"), dict) and m.get("id") and m.get("model") != "<synthetic>":
                    usage[(e.get("sessionId"), m["id"])] = m["usage"]
        expected_out = sum(u.get("output_tokens", 0) for u in usage.values())
        got_out = sum((x["tokens"] or {}).get("output", 0) for x in self.api.get("/api/sessions"))
        self.assertGreaterEqual(got_out, expected_out)  # la session en cours peut avoir grandi
        self.assertLessEqual(got_out - expected_out, 50_000)
        print(f"\n    Jetons de sortie recomptés : {expected_out} (AgentTrail : {got_out})")
        print(f"\n    Sessions locales réelles : {o['sessions']} session(s), {o['events']} événements, {o['commands']} commandes, {o['filesModified']} fichiers, {o['errors']} erreurs")

    # ── Démonstration et suppression

    def test_50_demo_mode(self):
        self.api.upload(FIXTURE.read_text())
        status, r = self.api.json("POST", "/api/demo")
        self.assertEqual((status, r["sessions"]), (200, 3))
        sessions = self.api.get("/api/sessions")
        demo = [s for s in sessions if s["isDemo"]]
        self.assertEqual(len(demo), 3)
        self.assertTrue(all(s["title"].startswith("[Démo]") for s in demo))
        self.assertTrue(self.api.get("/api/stats/overview")["hasDemo"])
        self.assertEqual(self.api.get("/api/stats/analytics?period=7d")["sessions"], 3)
        self.api.json("POST", "/api/demo")  # recharger ne duplique pas
        self.assertEqual(len([s for s in self.api.get("/api/sessions") if s["isDemo"]]), 3)
        _, d = self.api.json("DELETE", "/api/demo")
        self.assertEqual(d["deleted"], 3)
        self.assertEqual(len(self.api.get("/api/sessions")), 1)

    def test_51_delete_session_and_all_data(self):
        self.api.upload(FIXTURE.read_text())
        sid = urllib.parse.quote(self.api.get("/api/sessions")[0]["id"], safe="")
        self.assertEqual(self.api.json("DELETE", f"/api/sessions/{sid}")[0], 200)
        self.assertEqual(self.api.json("DELETE", f"/api/sessions/{sid}")[0], 404)
        o = self.api.get("/api/stats/overview")
        self.assertEqual((o["events"], o["commands"], o["filesModified"]), (0, 0, 0))
        self.api.upload(FIXTURE.read_text().replace("Fonction de tri", "Autre"))
        self.api.json("DELETE", "/api/data")
        self.assertEqual(self.api.get("/api/health")["sessions"], 0)
        self.assertEqual(self.api.get("/api/imports"), [])

    def test_52_settings_validation(self):
        self.assertEqual(self.api.json("PUT", "/api/settings", {"maxImportMb": 0})[0], 400)
        self.assertEqual(self.api.json("PUT", "/api/settings", {"inconnu": True})[0], 400)
        status, s = self.api.json("PUT", "/api/settings", {"maxImportMb": 20})
        self.assertEqual((status, s["maxImportMb"]), (200, 20))


if __name__ == "__main__":
    unittest.main(verbosity=2)
