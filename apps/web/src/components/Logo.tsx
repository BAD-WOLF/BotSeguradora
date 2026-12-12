import { BRAND } from '../brand';
import { cx } from './ui';

/** Símbolo: o "V" de Vagalu, que também é o sinal de "marcado", com a luz âmbar do vaga-lume na ponta. */
export function LogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  return <img src="/favicon.svg" alt="" className={className} />;
}

/** Logo completa: símbolo + nome. "vaga" (o horário livre) + "lu" (a luz) em duas cores. */
export function Logo({ className, size = 'md', subtitle }: { className?: string; size?: 'sm' | 'md' | 'lg'; subtitle?: string }) {
  const mark = size === 'lg' ? 'h-12 w-12' : size === 'sm' ? 'h-7 w-7' : 'h-9 w-9';
  const text = size === 'lg' ? 'text-3xl' : size === 'sm' ? 'text-lg' : 'text-xl';
  const split = BRAND.name.length > 2 ? BRAND.name.length - 2 : BRAND.name.length;
  return (
    <span className={cx('inline-flex items-center gap-2', className)}>
      <LogoMark className={mark} />
      <span className="leading-tight">
        <span className="sr-only">{BRAND.name}</span>
        <span className={cx('block font-extrabold tracking-tight text-zinc-900', text)} aria-hidden="true">
          {BRAND.name.slice(0, split)}
          <span className="text-brand-700">{BRAND.name.slice(split)}</span>
        </span>
        {subtitle && <span className="block max-w-[150px] truncate text-xs font-normal text-zinc-500">{subtitle}</span>}
      </span>
    </span>
  );
}
