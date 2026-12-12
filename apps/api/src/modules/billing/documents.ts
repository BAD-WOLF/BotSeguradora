/** CPF, CNPJ e telefone (sem banco: testável sozinho). */
export const digits = (v: string | null | undefined) => (v ?? '').replace(/\D+/g, '');

export function validCpf(value: string): boolean {
  const cpf = digits(value);
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const t of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < t; i++) sum += Number(cpf[i]) * (t + 1 - i);
    if (((sum * 10) % 11) % 10 !== Number(cpf[t])) return false;
  }
  return true;
}

export function validCnpj(value: string): boolean {
  const cnpj = digits(value);
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calc = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = w.reduce((acc, wi, i) => acc + Number(cnpj[i]) * wi, 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
}

export const validDocument = (v: string) => {
  const d = digits(v);
  return d.length === 11 ? validCpf(d) : d.length === 14 ? validCnpj(d) : false;
};

/** Telefone sem o 55 do Brasil (o boleto da Efí pede DDD + número). */
export function localPhone(v: string | null | undefined): string {
  const d = digits(v);
  return d.length > 11 && d.startsWith('55') ? d.slice(2) : d;
}

export const validPhone = (v: string) => /^[1-9]{2}9?\d{8}$/.test(localPhone(v));

/** Provedor da cobrança: o salvo no Admin do SaaS ou BILLING_PROVIDER. */
