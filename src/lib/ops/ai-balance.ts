// Saldo, ritmo y umbral de alerta de los proveedores de IA. PURO (sin red ni
// Supabase): lo usan las tarjetas del panel de operación y las alertas de saldo
// bajo, y `test:unit` lo cubre entero.
//
// El saldo real no se consulta por API: se estima con la última anotación del
// super_admin menos el gasto registrado desde entonces. Por eso el ritmo también
// sale de datos que el CRM controla (fotos del saldo o gasto diario).

const DAY_MS = 86_400_000

/** Saldo por debajo de esto dispara alerta sin importar el ritmo. */
export const AI_BALANCE_LOW_USD = 5
/** Días de saldo por debajo de los que dispara alerta. */
export const AI_BALANCE_LOW_DAYS = 3

/** Gasto diario promedio. Un día sin registros cuenta como cero: si no se
 *  promediara así, un mes con días quietos parecería más caro de lo que es.
 *  Los días con costo no finito se descartan antes de promediar. */
export function averageDailySpend(days: { day: string; cost_usd: number }[]): number | null {
  const valid = days.filter(d => Number.isFinite(d.cost_usd))
  if (valid.length === 0) return null
  const total = valid.reduce((sum, d) => sum + d.cost_usd, 0)
  return total / valid.length
}

/** Ritmo de bajada del saldo por día, a partir de fotos que pueden caer en días
 *  salteados o repetirse. Se divide la bajada total entre los días reales que
 *  cubren esos pares, no entre el número de pares: un par de 2 días con bajada
 *  de 4 es 2 por día, no 4.
 *  - Una subida es una recarga: ese par se excluye (ni bajada ni días).
 *  - Un par con el mismo instante (o desordenado hacia atrás) no tiene tiempo
 *    transcurrido y se descarta.
 *  - Fotos con saldo no finito o fecha no parseable se ignoran.
 *  Devuelve null si no queda ningún par válido. */
export function averageDailyDrop(snapshots: { captured_at: string; balance_usd: number }[]): number | null {
  const valid = snapshots
    .map(s => ({ t: Date.parse(s.captured_at), balance: s.balance_usd }))
    .filter(s => Number.isFinite(s.t) && Number.isFinite(s.balance))
    .sort((a, b) => a.t - b.t)
  let totalDrop = 0
  let totalDays = 0
  for (let i = 1; i < valid.length; i++) {
    const elapsedDays = (valid[i].t - valid[i - 1].t) / DAY_MS
    if (elapsedDays <= 0) continue
    const drop = valid[i - 1].balance - valid[i].balance
    if (drop < 0) continue
    totalDrop += drop
    totalDays += elapsedDays
  }
  return totalDays === 0 ? null : totalDrop / totalDays
}

/** Días que alcanza el saldo al ritmo dado. Sin ritmo (null o 0) no hay forma de
 *  estimarlo, así que devuelve null en vez de infinito. */
export function daysLeft(balanceUsd: number, perDay: number | null): number | null {
  if (perDay === null || perDay <= 0) return null
  return Math.max(balanceUsd, 0) / perDay
}

/** Alerta si el monto es bajo o si, con ritmo conocido, se agota en menos de
 *  AI_BALANCE_LOW_DAYS. Sin ritmo sólo cuenta el monto. */
export function isBalanceLow(balanceUsd: number, days: number | null): boolean {
  if (balanceUsd < AI_BALANCE_LOW_USD) return true
  return days !== null && days < AI_BALANCE_LOW_DAYS
}
