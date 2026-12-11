export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code = 'error',
    public details?: unknown,
  ) {
    super(message);
  }
}
export const notFound = (what = 'Recurso') => new AppError(404, `${what} não encontrado`, 'not_found');
export const forbidden = (msg = 'Sem permissão') => new AppError(403, msg, 'forbidden');
export const badRequest = (msg: string, details?: unknown) => new AppError(400, msg, 'bad_request', details);
export const conflict = (msg: string) => new AppError(409, msg, 'conflict');
export const planLimit = (msg: string, details?: unknown) => new AppError(402, msg, 'plan_limit', details);
