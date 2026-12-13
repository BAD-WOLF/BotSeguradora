/** Números de telefone: funções puras (testadas em phone.test.ts). */

/**
 * Número em dígitos com DDI. Aceita "(71) 98405-6597", "71984056597", "+55 71 98405-6597".
 * Sem DDI (e sem "+") e com 10 ou 11 dígitos, assume Brasil (55).
 */
export function normalizePhone(input: string): string | null {
  const d = input.replace(/\D/g, '').replace(/^0+/, '');
  // com "+" na frente, a pessoa já disse o país; sem ele, 10 ou 11 dígitos é DDD + número do Brasil
  const international = input.trim().startsWith('+');
  const full = !international && (d.length === 10 || d.length === 11) ? `55${d}` : d;
  if (full.startsWith('55')) {
    // Brasil: DDD de 11 a 99 e celular com 8 ou 9 dígitos
    if (!/^55[1-9][1-9]\d{8,9}$/.test(full)) return null;
    return full;
  }
  return /^[1-9]\d{9,14}$/.test(full) ? full : null;
}

/** "5571984056597" -> "+55 (71) 9****-6597" */
export function maskPhone(p: string): string {
  if (p.startsWith('55') && p.length >= 12) {
    const ddd = p.slice(2, 4);
    const rest = p.slice(4);
    return `+55 (${ddd}) ${rest.slice(0, 1)}****-${rest.slice(-4)}`;
  }
  return `+${p.slice(0, 2)} ****${p.slice(-4)}`;
}
