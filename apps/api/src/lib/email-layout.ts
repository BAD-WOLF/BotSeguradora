import { BRAND } from './brand.js';
import type { Mail } from './mailer.js';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface EmailContent {
  title: string;
  intro: string;
  /** blocos copiáveis (ex.: código Pix, linha do boleto) */
  codes?: { label: string; value: string }[];
  button?: { label: string; link: string };
  outro?: string;
}

/** E-mail simples e legível em qualquer aplicativo (tabelas + estilos inline). */
export function emailLayout(c: EmailContent): Pick<Mail, 'html' | 'text'> {
  const name = `${esc(BRAND.name.slice(0, BRAND.accentFrom))}<span style="color:${BRAND.accent}">${esc(BRAND.name.slice(BRAND.accentFrom))}</span>`;
  const codes = (c.codes ?? [])
    .map(
      (k) => `<tr><td style="padding-top:16px;font-size:13px;font-weight:700;color:#3f3f46">${esc(k.label)}</td></tr>
<tr><td style="padding-top:6px"><div style="font-family:Consolas,Menlo,monospace;font-size:13px;background:#f4f4f5;border-radius:8px;padding:12px;word-break:break-all">${esc(k.value)}</div></td></tr>`,
    )
    .join('\n');
  const button = c.button
    ? `<tr><td style="padding:28px 0 8px"><a href="${esc(c.button.link)}" style="background:${BRAND.color};color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 24px;border-radius:12px;display:inline-block">${esc(c.button.label)}</a></td></tr>`
    : '';
  const outro = c.outro || c.button
    ? `<tr><td style="padding-top:16px;font-size:13px;line-height:1.5;color:#71717a">${c.outro ? esc(c.outro) : ''}${c.button ? `${c.outro ? '<br><br>' : ''}Se o botão não funcionar, copie e cole este endereço no navegador:<br><span style="word-break:break-all;color:${BRAND.color}">${esc(c.button.link)}</span>` : ''}</td></tr>`
    : '';
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:32px">
<tr><td style="font-size:22px;font-weight:800;color:${BRAND.color}">${name}</td></tr>
<tr><td style="padding-top:20px;font-size:20px;font-weight:700">${esc(c.title)}</td></tr>
<tr><td style="padding-top:12px;font-size:16px;line-height:1.5;white-space:pre-line">${esc(c.intro)}</td></tr>
${codes}
${button}
${outro}
</table>
<p style="max-width:520px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#71717a;text-align:center">${esc(BRAND.name)} é um produto <a href="${BRAND.company.site}" style="color:#71717a">${BRAND.company.name}</a>. © ${new Date().getFullYear()} ${BRAND.company.name}. Todos os direitos reservados.<br><a href="${BRAND.company.site}" style="color:#71717a">${BRAND.company.site.replace(/^https:\/\//, '').replace(/\/$/, '')}</a> · <a href="https://wa.me/${BRAND.company.whatsapp}" style="color:#71717a">WhatsApp ${BRAND.company.whatsappLabel}</a></p>
</td></tr></table></body></html>`;
  const text = [c.title, c.intro, ...(c.codes ?? []).map((k) => `${k.label}\n${k.value}`), c.button ? `${c.button.label}: ${c.button.link}` : '', c.outro ?? '', `--\n${BRAND.name} é um produto ${BRAND.company.name} · ${BRAND.company.site}`].filter(Boolean).join('\n\n');
  return { html, text };
}
