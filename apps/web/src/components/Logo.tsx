import { BRAND } from '../brand';
import { cx } from './ui';

/** Símbolo: balão de conversa com o sinal de "marcado" e o pontinho coral de notificação. */
export function LogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  return <img src="/favicon.svg" alt="" className={className} />;
}

/** Logo completa: símbolo + nome. O acento do "í" vira o pontinho coral da marca. */
export function Logo({ className, size = 'md', subtitle }: { className?: string; size?: 'sm' | 'md' | 'lg'; subtitle?: string }) {
  const mark = size === 'lg' ? 'h-12 w-12' : size === 'sm' ? 'h-7 w-7' : 'h-9 w-9';
  const text = size === 'lg' ? 'text-3xl' : size === 'sm' ? 'text-lg' : 'text-xl';
  const base = BRAND.name.slice(0, -1);
  return (
    <span className={cx('inline-flex items-center gap-2', className)}>
      <LogoMark className={mark} />
      <span className="leading-tight">
        <span className="sr-only">{BRAND.name}</span>
        <span className={cx('block font-extrabold tracking-tight text-zinc-900', text)} aria-hidden="true">
          {base}
          {/* a última letra na cor de destaque: o "í" do "marca aí" */}
          <span className="text-accent-500">{BRAND.name.slice(-1)}</span>
        </span>
        {subtitle && <span className="block max-w-[150px] truncate text-xs font-normal text-zinc-500">{subtitle}</span>}
      </span>
    </span>
  );
}
