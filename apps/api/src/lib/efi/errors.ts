/** Erro da Efí com o status HTTP (quando houve resposta) e a mensagem que a Efí deu. */
export class EfiError extends Error {
  constructor(
    message: string,
    public status: number | null = null,
    public body: unknown = null,
  ) {
    super(message);
    this.name = 'EfiError';
  }

  static fromResponse(what: string, status: number, body: unknown): EfiError {
    const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const desc = b.error_description;
    const parts = [
      // API Pix: {title, detail} ou {nome, mensagem}
      str(b.title) ?? str(b.nome),
      str(b.detail) ?? str(b.mensagem) ?? str(b.message),
      // API Cobranças: {error, error_description} ou error_description = {property, message}
      str(desc) ?? str(b.error),
      desc && typeof desc === 'object' ? [str((desc as Record<string, unknown>).property), str((desc as Record<string, unknown>).message)].filter(Boolean).join(': ') || null : null,
      // API Pix: cada campo recusado em "violacoes" ({razao, propriedade})
      ...(Array.isArray(b.violacoes) ? b.violacoes : []).map((v) => {
        const o = (v ?? {}) as Record<string, unknown>;
        return [str(o.propriedade), str(o.razao)].filter(Boolean).join(': ') || null;
      }),
    ].filter((x): x is string => !!x);
    const text = !parts.length && typeof body === 'string' && body.trim() ? body.trim() : parts.join(' | ');
    return new EfiError(`${what} recusou (HTTP ${status})${text ? `: ${text.slice(0, 500)}` : ''}`, status, body);
  }
}

/**
 * Falha de rede (sem resposta da Efí). `code` diz em que ponto: ECONNREFUSED, ENOTFOUND... falham
 * antes de a chamada sair (repetir é seguro); RESPONSE_TIMEOUT, ECONNRESET podem ter chegado à Efí.
 */
export class EfiConnectionError extends Error {
  constructor(
    message: string,
    public code: string | null = null,
  ) {
    super(message);
    this.name = 'EfiConnectionError';
  }

  /** a chamada com certeza não chegou à Efí */
  get neverSent(): boolean {
    return !!this.code && NOT_SENT.has(this.code);
  }
}

const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'EADDRNOTAVAIL']);
