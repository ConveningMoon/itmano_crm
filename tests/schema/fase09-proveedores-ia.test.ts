import { describe, it, expect } from 'vitest'
import { createClient } from '@supabase/supabase-js'

// Node < 22 no trae WebSocket global y createClient lo exige al construirse.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ws = require('ws') as typeof WebSocket

// Fase 9: la migración 20261129120000_fase09_proveedores_ia añade el mapeo
// modelo → proveedor, la fila de WaveSpeed y el gasto diario.

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

describe.skipIf(!URL || !KEY)('fase 9: proveedores de IA', () => {
  const client = () => createClient(URL!, KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
    realtime: { transport: ws },
  })

  it('ai_provider_of mapea el modelo a su proveedor', async () => {
    const c = client()
    const casos: Array<[string, string]> = [
      ['wavespeed/google/nano-banana/edit', 'wavespeed'],
      ['gemini-2.5-flash-image', 'google_ai'],
      ['claude-sonnet-4-5', 'anthropic'],
    ]
    for (const [model, esperado] of casos) {
      const { data, error } = await c.rpc('ai_provider_of', { model })
      expect(error?.message).toBeUndefined()
      expect(data, model).toBe(esperado)
    }
  })

  it('ai_daily_spend devuelve una fila por día, incluidos los días en cero', async () => {
    const { data, error } = await client().rpc('ai_daily_spend', { p_provider: 'anthropic', p_days: 7 })
    expect(error?.message).toBeUndefined()
    expect(data).toHaveLength(7)
    const dias = (data ?? []).map((r: { day: string }) => r.day)
    expect(new Set(dias).size).toBe(7)
    const hoy = new Date().toISOString().slice(0, 10)
    expect(dias).not.toContain(hoy)
    for (const r of data ?? []) expect(Number(r.cost_usd)).toBeGreaterThanOrEqual(0)
  })

  it('existe la fila de proveedor wavespeed', async () => {
    const { data, error } = await client().from('provider_settings')
      .select('key, label').eq('key', 'wavespeed').maybeSingle()
    expect(error?.message).toBeUndefined()
    expect(data?.label).toBe('WaveSpeed (imágenes)')
  })
})
