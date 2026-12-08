/**
 * First address in the value, trimmed and lowercased, or null when it is not an address.
 *
 * Copied from MasRentable2's src/common/utils/texto.util.ts, which applies it on every write
 * of `empresas.email`. Using the same function on both sides is what makes an exact comparison
 * between what a person types and what MR2 stored a fair one: "Ventas@Empresa.co " typed at
 * the attendance form and "ventas@empresa.co" in MR2 are the same address.
 */
export function normalizarEmail(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const limpio = valor
    .trim()
    .toLowerCase()
    .split(/[\s;,/|]+/)[0];
  return /^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(limpio) ? limpio : null;
}

/** Escapes text for HTML, for anything put into an email that a person or MR2 wrote. */
export function escaparHtml(valor: string): string {
  return valor.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}
