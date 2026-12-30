import React, { useEffect, useState } from 'react';
import { Sun, Moon, MonitorSmartphone } from 'lucide-react';
import { getThemeMode, setThemeMode, ThemeMode } from '../services/theme';
const NEXT: Record<ThemeMode, ThemeMode> = { auto: 'light', light: 'dark', dark: 'auto' };
const LABEL: Record<ThemeMode, string> = { auto: 'Tema: automático (segue o aparelho)', light: 'Tema: claro', dark: 'Tema: escuro' };
export const ThemeToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [mode, setMode] = useState<ThemeMode>(getThemeMode());
  useEffect(() => {
    const h = (e: any) => setMode(e.detail.mode);
    window.addEventListener('escalas-theme', h);
    return () => window.removeEventListener('escalas-theme', h);
  }, []);
  const Icon = mode === 'dark' ? Moon : mode === 'light' ? Sun : MonitorSmartphone;
  return (
    <button type="button" title={LABEL[mode]} aria-label={LABEL[mode]}
      onClick={() => { const n = NEXT[mode]; setMode(n); setThemeMode(n); }}
      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800 text-amber-300 border border-slate-700 text-xs font-semibold hover:bg-slate-700 transition-colors ${className}`}>
      <Icon className="w-4 h-4" />
      <span className="hidden sm:inline">{mode === 'auto' ? 'Automático' : mode === 'dark' ? 'Escuro' : 'Claro'}</span>
    </button>
  );
};
