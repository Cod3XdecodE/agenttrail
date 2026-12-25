import '@testing-library/jest-dom/vitest';

// Les tests de composants vérifient les textes français ; l'anglais a ses propres tests.
if (typeof window !== 'undefined') window.localStorage.setItem('agenttrail-lang', 'fr');
