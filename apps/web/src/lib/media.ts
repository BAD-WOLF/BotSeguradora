import { ApiError, getToken, refresh } from './api';
import type { MediaItem } from './types';

/** "media:<id>" -> URL que o <img> consegue abrir; URL https passa direto */
export function imageUrl(ref?: string | null): string | undefined {
  if (!ref) return undefined;
  const m = /^media:([0-9a-fA-F-]{36})$/.exec(ref);
  return m ? `/api/media/${m[1]}` : ref;
}

export async function uploadImage(file: File, retry = true): Promise<MediaItem> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/media', { method: 'POST', body: form, credentials: 'include', headers: getToken() ? { authorization: `Bearer ${getToken()}` } : {} });
  if (res.status === 401 && retry && (await refresh())) return uploadImage(file, false);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.message ?? 'Não foi possível enviar a imagem', data?.error);
  return data as MediaItem;
}
