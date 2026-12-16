/** Formatea un monto en pesos ARS sin centavos: `$1.234` */
export function formatMonto(n: number): string {
  return `$${Math.abs(Math.round(n)).toLocaleString('es-AR')}`;
}

/**
 * Saldo de cuenta corriente del cliente. No cambia el número guardado.
 * Positivo es deuda (`$12.000`), cero es `$0` y negativo es importe a favor (`$6.000 a favor`).
 */
export function formatearSaldoCuenta(valor: number): string {
  const redondeado = Math.round(valor);
  if (!Number.isFinite(redondeado) || redondeado === 0) {
    return '$0';
  }
  const absoluto = `$${Math.abs(redondeado).toLocaleString('es-AR')}`;
  return redondeado < 0 ? `${absoluto} a favor` : absoluto;
}

/** Valor numérico entero para inputs de precio (sin decimales forzados). */
export function precioInputValue(n: number | string | null | undefined): string {
  const num = typeof n === 'string' ? parseFloat(n) : Number(n);
  if (!Number.isFinite(num) || num === 0) return '';
  return String(Math.round(num));
}
