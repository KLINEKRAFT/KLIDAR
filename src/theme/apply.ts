import { THEMES, isThemeId, type ThemeId } from './themes';

const KEY = 'klidar.theme';

export function applyTheme(id: ThemeId): void {
  const t = THEMES[id];
  const s = document.documentElement.style;
  s.setProperty('--bg', t.bg);
  s.setProperty('--panel', t.panel);
  s.setProperty('--text', t.text);
  s.setProperty('--dim', t.dim);
  s.setProperty('--line', t.line);
  s.setProperty('--accent', t.accent);
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Storage can be full or blocked; the theme still applies for this visit.
  }
}

export function savedTheme(): ThemeId {
  try {
    const v = localStorage.getItem(KEY);
    if (isThemeId(v)) return v;
  } catch {
    // fall through to the default
  }
  return 'gunmetal';
}
