import { Fragment } from 'react';

/** Mostra o *negrito* do WhatsApp como negrito de verdade. */
export function WaText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*[^*\n]+\*)/g).map((p, i) =>
        p.length > 2 && p.startsWith('*') && p.endsWith('*') ? <b key={i}>{p.slice(1, -1)}</b> : <Fragment key={i}>{p}</Fragment>,
      )}
    </>
  );
}
