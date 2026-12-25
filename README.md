<div align="center">

# AgentTrail

**English** · [Français](README.fr.md)

**See everything your AI coding agents did.**

Browse, search and compare Claude Code, Codex CLI and Aider sessions.
100% local, open source, no telemetry.

[![CI](https://github.com/Cod3XdecodE/agenttrail/actions/workflows/ci.yml/badge.svg)](https://github.com/Cod3XdecodE/agenttrail/actions/workflows/ci.yml)
![MIT license](https://img.shields.io/badge/license-MIT-FF7138)
![Node.js ≥ 20.19](https://img.shields.io/badge/node-%E2%89%A5%2020.19-FF3434)

![AgentTrail demo](docs/captures/en/demo.gif)

</div>

---

AgentTrail reads the session logs your coding agents already write to disk and turns them into a searchable timeline: messages, tool calls, shell commands, file edits, errors and token usage. Everything runs **on your machine**: no account, no subscription, no paid API.

## Features

| Section | What you get |
| --- | --- |
| **Overview** | Sessions, commands, files changed, errors, average duration, recent activity and charts |
| **Timeline** | Every event of a session, with category filters, search, keyboard navigation (`j` / `k`) and **token usage** as recorded by the agent |
| **File activity** | Files created, edited or deleted, with the diffs recorded by the agent |
| **Commands** | Every shell command with its result, exit code and duration. Commands are **never run** |
| **Analytics** | Most active sessions, most edited files, frequent commands and errors over 24 h, 7 d, 30 d or all time |
| **Compare** | Two sessions side by side, even from different agents. No score: recorded data only |
| **Global search** | `Ctrl K` across sessions, messages, commands and paths (SQLite FTS5) |
| **Import** | Drag and drop, detection of local sessions, or optional folder watching |
| **Export** | JSON, self-contained HTML report, Markdown and CSV, with **secret redaction** you can preview |
| **Languages** | English and French |

## Screenshots

> These screenshots only use the built-in fictional demo data.

| Timeline | File activity |
| --- | --- |
| ![Timeline](docs/captures/en/timeline.png) | ![Files](docs/captures/en/files.png) |
| **Analytics** | **Commands** |
| ![Analytics](docs/captures/en/analytics.png) | ![Commands](docs/captures/en/commands.png) |

## Getting started

You need **Node.js 20.19 or later**.

```bash
git clone https://github.com/Cod3XdecodE/agenttrail.git
cd agenttrail
npm install
npm run build
npm start
```

Then open **http://localhost:4317** and click **Import sessions**, or **Load demo** to look around first.

> `better-sqlite3` ships prebuilt binaries for common platforms. Elsewhere, you need a C++ compiler and Python (`build-essential` on Debian or Ubuntu).

## Supported agents

| Agent | Where the history is read |
| --- | --- |
| **Claude Code** | `~/.claude/projects/<project>/<session>.jsonl`, subagents included |
| **Codex CLI** | `~/.codex/sessions/YYYY/MM/DD/rollout-….jsonl`, and archived `.jsonl.zst` sessions (Node.js 22.15 or later) |
| **Aider** | `.aider.chat.history.md` at the root of each project; choose the folder to scan in Settings |

Importing a session again only adds its new events.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `AGENTTRAIL_PORT` | `4317` | HTTP port (the server only listens on `127.0.0.1`) |
| `AGENTTRAIL_DB` | `data/agenttrail.sqlite` | SQLite database location |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude Code configuration folder |
| `CODEX_HOME` | `~/.codex` | Codex CLI folder |
| `AGENTTRAIL_WATCH_INTERVAL_MS` | `10000` | Folder watching interval, in milliseconds |

## Privacy

- The server listens on `127.0.0.1` only and checks the `Host` and `Origin` headers.
- No telemetry and no outgoing requests.
- Imported commands are historical data. They are never run.
- Imported content is displayed as text, and HTML reports are fully escaped.
- Exports are redacted: API keys, tokens, passwords, cloud credentials, private keys. **Redaction relies on known patterns, so review an export before sharing it.**
- The local database holds your histories **unredacted** and is not encrypted. On Linux and macOS, only your user account can read it.

See [SECURITY.md](SECURITY.md) (in French) for the threat model.

## Known limitations

- AgentTrail never invents data. An exit code, duration or token count missing from the log stays empty, and costs are not estimated.
- A command's duration is the time between the call and its result, so it can include time spent waiting for your approval.
- File deletions are only detected for simple `rm` commands.
- Aider only records when a session starts: its events have no time, and its commands have no recorded result.
- Global search matches event summaries as stored, in French (for example "Modification de…"). Messages, commands and paths are searched as they are.

The [French README](README.fr.md) describes the supported log formats and every limitation in detail.

## Development

```bash
npm run dev           # API on :4317, interface on :5173
npm run typecheck
npm test              # unit tests (Vitest)
npm run build
npm run test:python   # end-to-end HTTP checks
npm run test:e2e      # browser tests (Playwright)
```

Built with React, TypeScript, Vite, Tailwind CSS, Express and SQLite. Much of the code was written with Claude Code.

## Contributing

Bug reports, ideas and new agent adapters are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) and the [roadmap](ROADMAP.md) (both mostly in French). Issues in English are fine.

## Author

**Cod3XdecodE** · [w3lc0m3](https://cod3xdecode.github.io/w3lc0m3/) · [GitHub](https://github.com/Cod3XdecodE) · [Cod3XdecodE@protonmail.com](mailto:Cod3XdecodE@protonmail.com)

## License

[MIT](LICENSE)
