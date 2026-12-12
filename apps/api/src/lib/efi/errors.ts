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
    const b = (body ?? {}) as Record<string, unknown>;
    // formatos da API Cobranças ({error_description}) e da API Pix ({nome, mensagem} / {title, detail})
    const desc = [b.error_description, b.mensagem, b.detail, b.error, b.title, b.nome]
      .map((v) => (typeof v === 'string' ? v : v && typeof v === 'object' ? JSON.stringify(v) : ''))
      .find((v) => v);
    return new EfiError(`${what} recusou (HTTP ${status})${desc ? `: ${String(desc).slice(0, 300)}` : ''}`, status, body);
  }
}

/** Falha de rede (sem resposta da Efí). */
export class EfiConnectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EfiConnectionError';
  }
}
