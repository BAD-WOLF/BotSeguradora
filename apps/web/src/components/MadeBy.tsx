import { BRAND } from '../brand';
import { cx } from './ui';

const C = BRAND.company;

/**
 * Autoria e direitos autorais da VieiraTechnology. Vai em todo lugar público e no painel.
 * full: com o site e o WhatsApp; compact: uma linha só (barra lateral, telas de entrar).
 */
export function MadeBy({ variant = 'full', className }: { variant?: 'full' | 'compact'; className?: string }) {
  const year = new Date().getFullYear();
  const years = year > C.since ? `${C.since}–${year}` : String(C.since);
  const site = (
    <a href={C.site} target="_blank" rel="noopener" className="font-semibold underline-offset-2 hover:underline">
      {C.name}
    </a>
  );
  if (variant === 'compact') {
    return (
      <p className={cx('text-[11px] leading-snug text-zinc-500', className)} data-testid="feito-por">
        Feito por {site} · © {years}
      </p>
    );
  }
  return (
    <div className={cx('space-y-1 text-xs text-zinc-500', className)} data-testid="feito-por">
      <p>
        {BRAND.name} é um produto {site}. © {years} {C.name}. Todos os direitos reservados.
      </p>
      <p>
        <a href={C.site} target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-zinc-800">
          {C.site.replace(/^https:\/\//, '').replace(/\/$/, '')}
        </a>
        {' · '}
        <a href={`https://wa.me/${C.whatsapp}`} target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-zinc-800">
          WhatsApp {C.whatsappLabel}
        </a>
      </p>
    </div>
  );
}
