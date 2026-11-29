// Saldo, ritmo y umbral de alerta de los proveedores de IA. PURO (sin red ni
// Supabase): lo usan las tarjetas del panel de operación y las alertas de saldo
// bajo, y `test:unit` lo cubre entero.
//
// El saldo real no se consulta por API: se estima con la última anotación del
// super_admin menos el gasto registrado desde entonces. Por eso el ritmo también
// sale de datos que el CRM controla (fotos del saldo o gasto diario).

/** Saldo por debajo de esto dispara alerta sin importar el ritmo. */
export const AI_BALANCE_LOW_USD = 5
/** Días de saldo por debajo de los que dispara alerta. */
export const AI_BALANCE_LOW_DAYS = 3

/** Gasto diario promedio. Un día sin registros cuenta como cero: si no se
 *  promediara así, un mes con días quietos parecería más caro de lo que es. */
export function averageDailySpend(days: { day: string; cost_usd: number }[]): number | null {
  if (days.length === 0) return null
  const total = days.reduce((sum, d) => sum + d.cost_usd, 0)
  return total / days.length
}

/** Bajada promedio del saldo entre fotos consecutivas. Una subida es una recarga,
 *  no un ahorro: ese par se excluye del promedio en vez de contarse como cero,
 *  porque contarlo como cero diluiría el ritmo real de gasto. */
export function averageDailyDrop(snapshots: { captured_at: string; balance_usd: number }[]): number | null {
  if (snapshots.length < 2) return null
  const sorted = [...snapshots].sort((a, b) => Date.parse(a.captured_at) - Date.parse(b.captured_at))
  let total = 0
  let pairs = 0
  for (let i = 1; i < sorted.length; i++) {
    const drop = sorted[i - 1].balance_usd - sorted[i].balance_usd
    if (drop < 0) continue
    total += drop
    pairs++
  }
  return pairs === 0 ? null : total / pairs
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
