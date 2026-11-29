import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  NOTIFICATION_TYPES, telegramGroupOf, isMutableGroup, TELEGRAM_GROUPS, MUTABLE_TELEGRAM_GROUPS,
} from '@/lib/notifications/telegram-groups'

// Tabla del spec §2.
const ESPERADO: Record<string, string> = {
  hot_lead: 'hot', score_threshold: 'hot',
  email_replied: 'replies',
  contact_us: 'contacts', contact_form_question: 'contacts', lead_created: 'contacts',
  event_submission: 'events',
  lead_deleted: 'team', event_added: 'team', event_deleted: 'team', lm_added: 'team', lm_deleted: 'team',
  subscription_request: 'account',
}

describe('grupos de Telegram', () => {
  it('cada tipo del CHECK tiene grupo explícito', () => {
    expect(NOTIFICATION_TYPES).toHaveLength(13)
    for (const t of NOTIFICATION_TYPES) {
      expect(ESPERADO[t], `falta ${t} en la tabla del spec`).toBeDefined()
      expect(telegramGroupOf(t)).toBe(ESPERADO[t])
    }
  })

  it('NOTIFICATION_TYPES coincide con el CHECK de la última migración que lo define', () => {
    const dir = join(process.cwd(), 'supabase', 'migrations')
    const latest = readdirSync(dir)
      .filter(f => f.endsWith('.sql'))
      .filter(f => readFileSync(join(dir, f), 'utf8').includes('notifications_type_check'))
      .sort()
      .at(-1)!
    const sql = readFileSync(join(dir, latest), 'utf8')
    const afterAdd = sql.slice(sql.search(/add\s+constraint\s+notifications_type_check/i))
    const list = afterAdd.match(/array\s*\[([^\]]*)\]/i)?.[1] ?? ''
    const fromSql = [...list.matchAll(/'([^']+)'/g)].map(m => m[1])
    expect(fromSql.length).toBeGreaterThan(0)
    expect([...NOTIFICATION_TYPES].sort()).toEqual([...fromSql].sort())
  })

  it('subscription_request es account y no es silenciable', () => {
    expect(telegramGroupOf('subscription_request')).toBe('account')
    expect(isMutableGroup('account')).toBe(false)
    expect(TELEGRAM_GROUPS).toContain('account')
    expect(MUTABLE_TELEGRAM_GROUPS).not.toContain('account')
    expect(isMutableGroup('hot')).toBe(true)
  })

  it('tipo desconocido cae en team', () => {
    expect(telegramGroupOf('algo_nuevo')).toBe('team')
  })
})
