export type ThemeMode = 'auto' | 'light' | 'dark';
const KEY = 'escalas-theme';
const mq = () => window.matchMedia('(prefers-color-scheme: dark)');
export function getThemeMode(): ThemeMode {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'auto';
}
export function isDark(mode = getThemeMode()): boolean {
  return mode === 'dark' || (mode === 'auto' && mq().matches);
}
export function applyTheme(mode = getThemeMode()): boolean {
  const dark = isDark(mode);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', dark ? '#0f172a' : '#1e293b'));
  try { (window as any).AndroidEscalas?.setTheme?.(dark); } catch {}
  window.dispatchEvent(new CustomEvent('escalas-theme', { detail: { mode, dark } }));
  return dark;
}
export function setThemeMode(mode: ThemeMode) { localStorage.setItem(KEY, mode); applyTheme(mode); }
export function initTheme() {
  applyTheme();
  mq().addEventListener?.('change', () => { if (getThemeMode() === 'auto') applyTheme('auto'); });
}
