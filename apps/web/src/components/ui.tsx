import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Button({ variant = 'primary', size = 'md', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; size?: 'sm' | 'md' }) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm',
        variant === 'primary' && 'bg-brand-solid text-white hover:bg-brand-solid-hover',
        variant === 'secondary' && 'border border-zinc-300 bg-surface text-zinc-800 hover:bg-zinc-100',
        variant === 'danger' && 'bg-red-600 text-white hover:bg-red-700',
        variant === 'ghost' && 'text-zinc-600 hover:bg-zinc-100',
        className,
      )}
    />
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-zinc-700">{label}</span>
      {children}
      {hint && <span className="block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

/**
 * Campo de senha com o botão "Mostrar": ajuda quem digita no celular ou enxerga pouco. O botão fica fora do rótulo,
 * para o leitor de tela ler só "Senha", e a dica é ligada ao campo.
 */
export function PasswordField({ label, hint, invalid, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string; hint?: string; invalid?: boolean }) {
  const [show, setShow] = useState(false);
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-zinc-700">
        {label}
      </label>
      <div className="relative">
        <input
          {...p}
          id={id}
          type={show ? 'text' : 'password'}
          aria-describedby={hint ? `${id}-dica` : undefined}
          aria-invalid={invalid || undefined}
          className={cx(inputCls, 'pr-20', invalid && 'border-red-400', p.className)}
        />
        <button
          type="button"
          aria-pressed={show}
          onClick={() => setShow(!show)}
          className="absolute inset-y-1 right-1 rounded-md px-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
        >
          {show ? 'Ocultar' : 'Mostrar'}
        </button>
      </div>
      {hint && (
        <span id={`${id}-dica`} className="block text-xs text-zinc-500">
          {hint}
        </span>
      )}
    </div>
  );
}

const inputCls = 'w-full rounded-lg border border-zinc-300 bg-surface px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100';
export const Input = (p: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) => <input {...p} className={cx(inputCls, p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(inputCls, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(inputCls, p.className)} />;

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl border border-zinc-200 bg-surface', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-zinc-100 px-5 py-3">
          <h2 className="font-semibold text-zinc-800">{title}</h2>
          <div className="flex gap-2">{actions}</div>
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

const badgeColors: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  yellow: 'bg-amber-50 text-amber-700 ring-amber-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  gray: 'bg-zinc-100 text-zinc-600 ring-zinc-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
};
export function Badge({ color = 'gray', children }: { color?: keyof typeof badgeColors; children: ReactNode }) {
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', badgeColors[color])}>{children}</span>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      <div className="flex gap-2">{actions}</div>
    </div>
  );
}

export function Modal(props: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean | 'xl' }) {
  return props.open ? <ModalBody {...props} /> : null;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/**
 * Janela acessível: anunciada como diálogo com o título, Esc fecha, o foco entra nela (no campo com autoFocus ou no
 * primeiro), o Tab não escapa para a página de trás e, ao fechar, volta para quem a abriu.
 */
function ModalBody({ onClose, title, children, wide }: { onClose: () => void; title: string; children: ReactNode; wide?: boolean | 'xl' }) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;
  // quem abriu a janela: lido no primeiro render, antes de um campo com autoFocus pegar o foco
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const el = box.current!;
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[autofocus]') ?? el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    // se o foco sair da janela por qualquer caminho (Tab, clique fora, leitor de tela), volta para dentro dela
    const onFocusIn = (e: FocusEvent) => {
      if (!el.contains(e.target as Node)) (el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, [opener]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-16" onMouseDown={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx('w-full rounded-xl bg-surface shadow-xl outline-none', wide === 'xl' ? 'max-w-5xl' : wide ? 'max-w-3xl' : 'max-w-lg')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-zinc-100 px-5 py-3">
          <h2 id={titleId} className="font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900" aria-label="Fechar">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">{children}</div>;
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error as { message?: string; details?: { path: string; message: string }[] };
  return (
    <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
      {e.message ?? 'Erro'}
      {Array.isArray(e.details) && (
        <ul className="mt-1 list-disc pl-5">
          {e.details.slice(0, 8).map((d, i) => (
            <li key={i}>
              <code>{d.path || 'raiz'}</code>: {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export { cx };
