import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type DragEvent } from 'react';
import { api } from '../lib/api';
import { imageUrl, uploadImage } from '../lib/media';
import type { MediaItem } from '../lib/types';
import { Icon } from './icons';
import { Button, cx, ErrorText, Modal } from './ui';

interface Props {
  value?: string | null;
  onChange: (ref: string | undefined) => void;
  /** "thumb": quadradinho ao lado da opção; "card": área grande com prévia */
  variant?: 'thumb' | 'card';
  label?: string;
  hint?: string;
}

/** Escolher foto: enviar do computador/celular ou reaproveitar uma já enviada. */
export function ImagePicker({ value, onChange, variant = 'card', label = 'Foto', hint }: Props) {
  const [open, setOpen] = useState(false);
  const src = imageUrl(value);

  return (
    <>
      {variant === 'thumb' ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={value ? 'Trocar a foto desta opção' : 'Colocar uma foto nesta opção'}
          aria-label={value ? 'Trocar foto' : 'Adicionar foto'}
          className={cx('relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg border text-zinc-400 hover:bg-zinc-100', value ? 'border-brand-500' : 'border-dashed border-zinc-300')}
        >
          {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <PhotoIcon />}
        </button>
      ) : (
        <div>
          <div className="mb-1 text-sm font-medium text-zinc-700">{label}</div>
          {src ? (
            <div className="flex items-center gap-3">
              <img src={src} alt="" className="h-20 w-28 rounded-lg border border-zinc-200 object-cover" />
              <div className="flex flex-col gap-1.5">
                <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Trocar foto</Button>
                <button type="button" onClick={() => onChange(undefined)} className="text-left text-xs text-zinc-500 hover:text-red-600">Remover</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 rounded-lg border-2 border-dashed border-zinc-300 p-3 text-left text-sm text-zinc-500 hover:bg-zinc-50">
              <PhotoIcon /> Adicionar uma foto (opcional)
            </button>
          )}
          {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
        </div>
      )}
      {open && (
        <PickerModal
          current={value}
          onClose={() => setOpen(false)}
          onPick={(ref) => {
            onChange(ref);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function PhotoIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="m21 16-5-5-8 8" />
    </svg>
  );
}

function PickerModal({ current, onClose, onPick }: { current?: string | null; onClose: () => void; onPick: (ref: string | undefined) => void }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const gallery = useQuery({ queryKey: ['media'], queryFn: () => api<MediaItem[]>('/media') });
  const upload = useMutation({
    mutationFn: (f: File) => uploadImage(f),
    onSuccess: (m) => {
      void qc.invalidateQueries({ queryKey: ['media'] });
      onPick(m.ref);
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => api(`/media/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['media'] }) });
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files[0];
    if (f) upload.mutate(f);
  };

  return (
    <Modal open onClose={onClose} title="Escolher foto" wide>
      <div className="space-y-5">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          onClick={() => input.current?.click()}
          className={cx('flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-center', drag ? 'border-brand-600 bg-brand-50' : 'border-zinc-300 hover:bg-zinc-50')}
        >
          <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-700"><Icon name="camera" className="h-6 w-6" /></span>
          <span className="font-medium">{upload.isPending ? 'Enviando…' : 'Toque para escolher uma foto'}</span>
          <span className="text-sm text-zinc-500">ou arraste a imagem para cá. JPG, PNG ou WEBP. A gente ajusta o tamanho para o WhatsApp.</span>
          <input
            ref={input}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Arquivo de imagem"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload.mutate(f);
              e.target.value = '';
            }}
          />
        </div>
        <ErrorText error={upload.error} />

        {(gallery.data?.length ?? 0) > 0 && (
          <div>
            <div className="mb-2 text-sm font-medium text-zinc-700">Ou use uma foto que você já enviou</div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {gallery.data!.map((m) => (
                <div key={m.id} className={cx('group relative overflow-hidden rounded-lg border-2', current === m.ref ? 'border-brand-600' : 'border-transparent')}>
                  <button type="button" onClick={() => onPick(m.ref)} className="block w-full" title={m.name ?? 'Usar esta foto'}>
                    <img src={m.url} alt={m.name ?? ''} className="aspect-square w-full object-cover" loading="lazy" />
                  </button>
                  <button
                    type="button"
                    onClick={() => confirm('Apagar esta foto? Onde ela estiver sendo usada, o robô vai mandar só o texto.') && remove.mutate(m.id)}
                    className="absolute right-1 top-1 hidden rounded-md bg-black/60 p-1 text-white group-hover:block"
                    aria-label="Apagar foto"
                  >
                    <Icon name="trash" className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        {current && (
          <button type="button" onClick={() => onPick(undefined)} className="text-sm text-red-600 hover:underline">Tirar a foto</button>
        )}
      </div>
    </Modal>
  );
}
