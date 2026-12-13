import { MadeBy } from './MadeBy';
import { Link, NavLink } from 'react-router-dom';
import { ThemeSwitcher } from '../lib/theme';
import { BRAND } from '../brand';
import { Logo } from './Logo';
import { Icon } from './icons';
import { cx } from './ui';

/** Cabeçalho das páginas abertas (antes do login). "Como usar" sempre bem à vista. */
export function PublicHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-zinc-200/70 bg-surface/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
        <Link to="/" aria-label="Sempraberto, página inicial">
          <Logo />
        </Link>
        <nav className="ml-auto flex items-center gap-2">
          <NavLink
            to="/como-usar"
            className={({ isActive }) =>
              cx('inline-flex items-center gap-1.5 rounded-full border-2 px-3.5 py-1.5 text-sm font-semibold', isActive ? 'border-accent-500 bg-accent-500 text-[#1f1300]' : 'border-accent-500 text-accent-600 hover:bg-accent-50')
            }
          >
            <Icon name="book" className="h-4 w-4" /> Como usar
          </NavLink>
          <a href="/#planos" className="hidden rounded-full px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 sm:inline-block">
            Planos
          </a>
          <Link to="/login" className="hidden rounded-full px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 sm:inline-block">
            Entrar
          </Link>
          <Link to="/register" className="hidden rounded-full bg-brand-solid px-4 py-2 text-sm font-semibold text-white hover:bg-brand-solid-hover sm:inline-block">
            Testar grátis
          </Link>
          <div className="hidden w-44 md:block">
            <ThemeSwitcher />
          </div>
        </nav>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="border-t border-zinc-200 bg-surface">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-zinc-500">
        <div className="max-w-sm space-y-2">
          <Logo size="sm" />
          <p className="text-xs">{BRAND.story}</p>
        </div>
        <div className="flex flex-wrap gap-4">
          <Link to="/como-usar" className="hover:text-zinc-800">Como usar</Link>
          <Link to="/register" className="hover:text-zinc-800">Criar conta</Link>
          <Link to="/login" className="hover:text-zinc-800">Entrar</Link>
          <a href="/api/docs" className="hover:text-zinc-800">API para desenvolvedores</a>
        </div>
        <div className="w-40 md:hidden"><ThemeSwitcher /></div>
      </div>
      <div className="border-t border-zinc-100">
        <MadeBy className="mx-auto max-w-6xl px-4 py-4" />
      </div>
    </footer>
  );
}
