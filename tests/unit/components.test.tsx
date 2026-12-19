// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiffView } from '../../client/src/components/DiffView';
import { CategoryBadge, CopyButton, EmptyState, Segmented, StatusBadge } from '../../client/src/components/ui';
import { fmtDuration, shortPath, sessionName } from '../../client/src/lib/format';

afterEach(cleanup);

describe('DiffView', () => {
  it('affiche un patch enregistré', () => {
    render(<DiffView diff={{ kind: 'patch', hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-ancien', '+nouveau'] }] }} />);
    expect(screen.getByText('@@ -1,1 +1,1 @@')).toBeInTheDocument();
    expect(screen.getByText('-ancien')).toBeInTheDocument();
    expect(screen.getByText('+nouveau')).toBeInTheDocument();
  });

  it('n’invente rien quand aucune différence n’est disponible', () => {
    render(<DiffView diff={null} />);
    expect(screen.getByText(/Aucune différence enregistrée/)).toBeInTheDocument();
    expect(screen.queryByTestId('diff-view')).not.toBeInTheDocument();
  });

  it('affiche le contenu comme du texte (pas de HTML injecté)', () => {
    const { container } = render(<DiffView diff={{ kind: 'content', content: '<img src=x onerror=alert(1)>' }} />);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('+<img src=x onerror=alert(1)>')).toBeInTheDocument();
  });
});

describe('composants d’interface', () => {
  it('affiche les catégories et statuts en français', () => {
    render(
      <>
        <CategoryBadge category="file_delete" />
        <StatusBadge status="error" />
        <StatusBadge status={null} />
      </>,
    );
    expect(screen.getByText('Suppression de fichier')).toBeInTheDocument();
    expect(screen.getByText('Erreur')).toBeInTheDocument();
  });

  it('affiche un état vide avec action', () => {
    render(<EmptyState title="Aucune session" description="Importez un fichier" action={<button>Importer</button>} />);
    expect(screen.getByRole('heading', { name: 'Aucune session' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Importer' })).toBeInTheDocument();
  });

  it('change la valeur d’un sélecteur segmenté', async () => {
    const onChange = vi.fn();
    render(<Segmented label="Période" value="7d" onChange={onChange} options={[{ value: '7d', label: '7 jours' }, { value: '30d', label: '30 jours' }]} />);
    expect(screen.getByRole('radio', { name: '7 jours' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: '30 jours' }));
    expect(onChange).toHaveBeenCalledWith('30d');
  });

  it('copie une commande sans l’exécuter', async () => {
    const user = userEvent.setup();
    render(<CopyButton text="rm -rf build" label="Copier la commande" />);
    await user.click(screen.getByRole('button', { name: 'Copier la commande' }));
    expect(await navigator.clipboard.readText()).toBe('rm -rf build');
    expect(screen.getByText('Copié')).toBeInTheDocument();
  });
});

describe('formatage', () => {
  it('formate les durées, chemins et noms', () => {
    expect(fmtDuration(null)).toBe('—');
    expect(fmtDuration(65_000)).toBe('1 min 05 s');
    expect(fmtDuration(3_720_000)).toBe('1 h 02 min');
    expect(shortPath('/a/b/c/d/e.ts')).toBe('…/c/d/e.ts');
    expect(sessionName({ title: null, externalId: 'abcdef123456' })).toBe('Session abcdef12');
  });
});
