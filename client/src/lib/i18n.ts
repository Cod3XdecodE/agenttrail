/**
 * Langue de l'interface. Les deux versions d'un texte sont écrites côte à côte avec `tr(fr, en)` :
 * une traduction ne peut donc pas manquer. La langue est fixée au chargement de la page ;
 * en changer recharge l'interface, ce qui permet d'utiliser `tr` dans les constantes de module.
 */
import type { Lang } from '../../../shared/i18n';

const KEY = 'agenttrail-lang';

function detect(): Lang {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === 'fr' || saved === 'en') return saved;
  } catch {
    /* stockage indisponible : langue du navigateur */
  }
  return typeof navigator !== 'undefined' && /^fr\b/i.test(navigator.language) ? 'fr' : 'en';
}

export const lang: Lang = detect();
export const LOCALE = lang === 'fr' ? 'fr-FR' : 'en-US';

export function tr(fr: string, en: string): string {
  return lang === 'fr' ? fr : en;
}

export function setLang(next: Lang): void {
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    /* le choix ne sera pas conservé */
  }
  window.location.reload();
}
