/**
 * Données de démonstration FICTIVES.
 * Elles sont générées au format JSONL de Claude Code puis importées par le parseur réel,
 * afin que la démonstration emprunte exactement le même chemin qu'un véritable import.
 * Les sessions sont marquées `is_demo` et leur titre commence par « [Démo] » (« [Demo] » en anglais).
 */
import { randomUUID } from 'node:crypto';
import type { Lang } from '../../shared/i18n.js';

interface Step {
  /** Décalage en secondes depuis le début de la session. */
  at: number;
  kind: 'user' | 'assistant' | 'bash' | 'write' | 'edit' | 'tool';
  text?: string;
  command?: string;
  description?: string;
  stdout?: string;
  error?: string;
  path?: string;
  content?: string;
  oldString?: string;
  newString?: string;
  tool?: string;
  input?: Record<string, unknown>;
  result?: string;
}

interface DemoSession {
  title: string;
  cwd: string;
  branch: string;
  hoursAgo: number;
  steps: Step[];
}

const SESSIONS: DemoSession[] = [
  {
    title: '[Démo] Initialisation d’un projet React',
    cwd: '/home/demo/projets/vitrine',
    branch: 'main',
    hoursAgo: 50,
    steps: [
      { at: 0, kind: 'user', text: 'Initialise un projet React avec Vite et crée un composant Carte.' },
      { at: 6, kind: 'assistant', text: 'Je crée le projet avec Vite puis j’installe les dépendances.' },
      { at: 9, kind: 'bash', command: 'npm create vite@latest vitrine -- --template react-ts', description: 'Créer le projet Vite', stdout: 'Scaffolding project in /home/demo/projets/vitrine...\nDone.' },
      { at: 31, kind: 'bash', command: 'npm install', description: 'Installer les dépendances', stdout: 'added 214 packages in 18s' },
      { at: 58, kind: 'write', path: '/home/demo/projets/vitrine/src/components/Carte.tsx', content: "export function Carte({ titre }: { titre: string }) {\n  return <article className=\"carte\">{titre}</article>;\n}\n" },
      { at: 75, kind: 'edit', path: '/home/demo/projets/vitrine/src/App.tsx', oldString: "import './App.css'", newString: "import './App.css'\nimport { Carte } from './components/Carte'" },
      { at: 82, kind: 'edit', path: '/home/demo/projets/vitrine/src/App.tsx', oldString: '<h1>Vite + React</h1>', newString: '<Carte titre="Bienvenue" />' },
      { at: 96, kind: 'bash', command: 'npm run build', description: 'Compiler le projet', stdout: 'vite v5 building for production...\n✓ 34 modules transformed.\n✓ built in 1.42s' },
      { at: 104, kind: 'assistant', text: 'Le projet est initialisé, le composant Carte est créé et la compilation réussit.' },
    ],
  },
  {
    title: '[Démo] Correction d’une erreur de compilation',
    cwd: '/home/demo/projets/api-taches',
    branch: 'fix/types',
    hoursAgo: 20,
    steps: [
      { at: 0, kind: 'user', text: 'La compilation échoue, peux-tu corriger ?' },
      { at: 4, kind: 'bash', command: 'npm run build', description: 'Reproduire l’erreur', error: "Exit code 2\nsrc/taches.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'." },
      { at: 12, kind: 'tool', tool: 'Read', input: { file_path: '/home/demo/projets/api-taches/src/taches.ts' }, result: '10\tinterface Tache {\n11\t  id: number;\n12\t  id: "a1";' },
      { at: 19, kind: 'assistant', text: 'L’identifiant est déclaré comme nombre mais reçoit une chaîne. Je corrige le type.' },
      { at: 25, kind: 'edit', path: '/home/demo/projets/api-taches/src/taches.ts', oldString: '  id: number;', newString: '  id: string;' },
      { at: 33, kind: 'bash', command: 'npm run build', description: 'Recompiler', stdout: 'tsc -p tsconfig.json\nCompilation terminée sans erreur.' },
      { at: 41, kind: 'bash', command: 'npm test', description: 'Lancer les tests', stdout: 'Tests: 12 passed, 12 total' },
      { at: 47, kind: 'assistant', text: 'Le type est corrigé, la compilation et les 12 tests passent.' },
    ],
  },
  {
    title: '[Démo] Nettoyage et documentation',
    cwd: '/home/demo/projets/api-taches',
    branch: 'main',
    hoursAgo: 3,
    steps: [
      { at: 0, kind: 'user', text: 'Supprime le fichier de configuration obsolète et ajoute une section Installation au README.' },
      { at: 5, kind: 'tool', tool: 'Glob', input: { pattern: '**/*.old.json' }, result: '/home/demo/projets/api-taches/config.old.json' },
      { at: 9, kind: 'bash', command: 'rm config.old.json', description: 'Supprimer la configuration obsolète', stdout: '' },
      { at: 16, kind: 'edit', path: '/home/demo/projets/api-taches/README.md', oldString: '# API Tâches', newString: '# API Tâches\n\n## Installation\n\n```bash\nnpm install\n```' },
      { at: 22, kind: 'bash', command: 'git status --short', description: 'Vérifier les modifications', stdout: ' D config.old.json\n M README.md' },
      { at: 30, kind: 'bash', command: 'git commit -am "docs: section installation"', description: 'Valider', stdout: '[main 4f2c1ab] docs: section installation\n 2 files changed, 6 insertions(+), 9 deletions(-)' },
      { at: 34, kind: 'assistant', text: 'Le fichier obsolète est supprimé et le README contient maintenant une section Installation.' },
    ],
  },
];

/** Version anglaise de la démonstration, appliquée aux textes de SESSIONS (du plus précis au plus court). */
const ENGLISH: [string, string][] = [
  ['[Démo] Initialisation d’un projet React', '[Demo] React project setup'],
  ['Initialise un projet React avec Vite et crée un composant Carte.', 'Set up a React project with Vite and create a Card component.'],
  ['Je crée le projet avec Vite puis j’installe les dépendances.', "I'll create the project with Vite, then install the dependencies."],
  ['Créer le projet Vite', 'Create the Vite project'],
  ['Installer les dépendances', 'Install dependencies'],
  ['Compiler le projet', 'Build the project'],
  ['Le projet est initialisé, le composant Carte est créé et la compilation réussit.', 'The project is set up, the Card component is created and the build succeeds.'],
  ['[Démo] Correction d’une erreur de compilation', '[Demo] Fixing a build error'],
  ['La compilation échoue, peux-tu corriger ?', 'The build is failing, can you fix it?'],
  ['Reproduire l’erreur', 'Reproduce the error'],
  ['L’identifiant est déclaré comme nombre mais reçoit une chaîne. Je corrige le type.', "The id is declared as a number but receives a string. I'll fix the type."],
  ['Recompiler', 'Build again'],
  ['Compilation terminée sans erreur.', 'Build finished with no errors.'],
  ['Lancer les tests', 'Run the tests'],
  ['Le type est corrigé, la compilation et les 12 tests passent.', 'The type is fixed; the build and all 12 tests pass.'],
  ['[Démo] Nettoyage et documentation', '[Demo] Cleanup and documentation'],
  ['Supprime le fichier de configuration obsolète et ajoute une section Installation au README.', 'Delete the obsolete config file and add an Installation section to the README.'],
  ['Supprimer la configuration obsolète', 'Delete the obsolete config'],
  ['Vérifier les modifications', 'Check the changes'],
  ['docs: section installation', 'docs: installation section'],
  ['Valider', 'Commit'],
  ['Le fichier obsolète est supprimé et le README contient maintenant une section Installation.', 'The obsolete file is deleted and the README now has an Installation section.'],
  ['api-taches', 'task-api'],
  ['/home/demo/projets', '/home/demo/projects'],
  ['vitrine', 'storefront'],
  ['taches.ts', 'tasks.ts'],
  ['interface Tache', 'interface Task'],
  ['API Tâches', 'Task API'],
  ['components/Carte', 'components/Card'],
  ['function Carte', 'function Card'],
  ['{ Carte }', '{ Card }'],
  ['<Carte titre=', '<Card title='],
  ['{ titre }: { titre: string }', '{ title }: { title: string }'],
  ['{titre}', '{title}'],
  ['className="carte"', 'className="card"'],
  ['Bienvenue', 'Welcome'],
];

function english(text: string): string {
  return ENGLISH.reduce((out, [fr, en]) => out.replaceAll(fr, en), text);
}

/** Construit un fichier JSONL au format Claude Code pour chaque session fictive. */
export function buildDemoFiles(now = new Date(), lang: Lang = 'fr'): { fileName: string; text: string }[] {
  const sessions = lang === 'en' ? (JSON.parse(JSON.stringify(SESSIONS), (_k, v: unknown) => (typeof v === 'string' ? english(v) : v)) as DemoSession[]) : SESSIONS;
  return sessions.map((demo, index) => {
    const sessionId = `demo-${index + 1}-${randomUUID().slice(0, 8)}`;
    const start = now.getTime() - demo.hoursAgo * 3600_000;
    const model = lang === 'en' ? 'demo-model' : 'modele-demo';
    const lines: unknown[] = [{ type: 'custom-title', customTitle: demo.title, sessionId }];
    let parent: string | null = null;
    const base = (at: number) => {
      const uuid = randomUUID();
      const e = {
        parentUuid: parent,
        isSidechain: false,
        sessionId,
        cwd: demo.cwd,
        gitBranch: demo.branch,
        version: lang === 'en' ? 'demo' : 'démo',
        uuid,
        timestamp: new Date(start + at * 1000).toISOString(),
      };
      parent = uuid;
      return e;
    };
    const toolPair = (step: Step, name: string, input: Record<string, unknown>, resultText: string, isError: boolean, tur: unknown) => {
      const id = `toolu_demo_${randomUUID().slice(0, 12)}`;
      lines.push({ ...base(step.at), type: 'assistant', message: { role: 'assistant', model, content: [{ type: 'tool_use', id, name, input }] } });
      lines.push({
        ...base(step.at + 2),
        type: 'user',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: resultText, is_error: isError }] },
        toolUseResult: tur,
      });
    };

    for (const step of demo.steps) {
      switch (step.kind) {
        case 'user':
          lines.push({ ...base(step.at), type: 'user', message: { role: 'user', content: step.text } });
          break;
        case 'assistant':
          lines.push({ ...base(step.at), type: 'assistant', message: { role: 'assistant', model, content: [{ type: 'text', text: step.text }] } });
          break;
        case 'bash':
          toolPair(
            step,
            'Bash',
            { command: step.command, description: step.description },
            step.error ?? step.stdout ?? '',
            Boolean(step.error),
            step.error ? `Error: ${step.error}` : { stdout: step.stdout ?? '', stderr: '', interrupted: false },
          );
          break;
        case 'write':
          toolPair(step, 'Write', { file_path: step.path, content: step.content }, `File created successfully at: ${step.path}`, false, {
            type: 'create',
            filePath: step.path,
            content: step.content,
            structuredPatch: [],
          });
          break;
        case 'edit': {
          const oldLines = (step.oldString ?? '').split('\n');
          const newLines = (step.newString ?? '').split('\n');
          toolPair(step, 'Edit', { file_path: step.path, old_string: step.oldString, new_string: step.newString }, `The file ${step.path} has been updated.`, false, {
            filePath: step.path,
            oldString: step.oldString,
            newString: step.newString,
            structuredPatch: [
              {
                oldStart: 1,
                oldLines: oldLines.length,
                newStart: 1,
                newLines: newLines.length,
                lines: [...oldLines.map((l) => `-${l}`), ...newLines.map((l) => `+${l}`)],
              },
            ],
          });
          break;
        }
        case 'tool':
          toolPair(step, step.tool ?? 'Outil', step.input ?? {}, step.result ?? '', false, null);
          break;
      }
    }
    return { fileName: `demo-${index + 1}.jsonl`, text: lines.map((l) => JSON.stringify(l)).join('\n') + '\n' };
  });
}
