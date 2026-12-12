import { Icon, type IconName } from '../components/icons';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type ThemeChoice = 'light' | 'dark' | 'system';
const KEY = 'sempraberto-theme';

function read(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    /* navegador sem storage: segue o sistema */
  }
  return 'system';
}

const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && media().matches);
  document.documentElement.classList.toggle('dark', dark);
  return dark;
}

// aplica antes do React montar, para não piscar branco no modo escuro
apply(read());

const Ctx = createContext<{ choice: ThemeChoice; dark: boolean; setChoice: (c: ThemeChoice) => void }>({ choice: 'system', dark: false, setChoice: () => {} });
export const useTheme = () => useContext(Ctx);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(read);
  const [dark, setDark] = useState(() => apply(read()));

  useEffect(() => {
    setDark(apply(choice));
    if (choice !== 'system') return;
    const m = media();
    const on = () => setDark(apply('system'));
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [choice]);

  const setChoice = (c: ThemeChoice) => {
    try {
      localStorage.setItem(KEY, c);
    } catch {
      /* ignora */
    }
    setChoiceState(c);
  };
  return <Ctx.Provider value={{ choice, dark, setChoice }}>{children}</Ctx.Provider>;
}

/** Seletor Claro / Escuro / Automático */
export function ThemeSwitcher() {
  const { choice, setChoice } = useTheme();
  const opts: [ThemeChoice, IconName, string][] = [
    ['light', 'sun', 'Claro'],
    ['dark', 'moon', 'Escuro'],
    ['system', 'monitor', 'Auto'],
  ];
  return (
    <div className="flex rounded-lg bg-zinc-100 p-0.5" role="radiogroup" aria-label="Aparência">
      {opts.map(([v, icon, label]) => (
        <button
          key={v}
          role="radio"
          aria-checked={choice === v}
          title={label}
          aria-label={label}
          onClick={() => setChoice(v)}
          className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-xs ${choice === v ? 'bg-surface font-medium shadow-sm' : 'text-zinc-500 hover:text-zinc-800'}`}
        >
          <Icon name={icon} className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}
