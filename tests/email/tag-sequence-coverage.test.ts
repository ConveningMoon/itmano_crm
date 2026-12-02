import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { getTagSequenceCoverage, getTagSequenceCoverageStrict } from '@/lib/data/tag-sequences'
import { tagMatrix } from '@/lib/emails/tag-matrix'

type Result = { data?: unknown; error?: { message: string } | null }

const OK: Record<string, Result> = {
  lead_tags: { data: [{ id: 'tag1', name: 'VIP', slug: 'vip', color: 'x', description: null, position: 0, requires_sequence: true }] },
  email_sequences:      { data: [{ id: 's1', name: 'VIP', language: 'es', active: true, trigger_tag_id: 'tag1' }] },
  agents:               { data: [{ language: 'es', languages: ['es'] }] },
  email_sequence_steps: { data: [{ id: 'p1', sequence_id: 's1' }] },
  lead_sequence_runs:   { data: [{ sequence_id: 's1', status: 'active' }] },
}

function fakeDb(results: Record<string, Result>) {
  vi.mocked(createAdminClient).mockReturnValue({
    from(table: string) {
      const result = { data: null, error: null, ...results[table] }
      const chain: Record<string, unknown> = { then: (res: (v: unknown) => unknown) => res(result) }
      for (const op of ['select', 'eq', 'not', 'order']) chain[op] = () => chain
      return chain
    },
  } as never)
}

beforeEach(() => vi.clearAllMocks())

describe('cobertura de secuencias por etiqueta', () => {
  it('las dos variantes dan lo mismo si todo se lee', async () => {
    fakeDb(OK)
    const strict = await getTagSequenceCoverageStrict('t1')
    expect(strict).toEqual(await getTagSequenceCoverage('t1'))
    expect(strict[0].slots[0].sequence).toMatchObject({ id: 's1', stepCount: 1, activeRunCount: 1 })
    expect(tagMatrix(strict).missing).toBe(0)
  })

  it.each(Object.keys(OK))('si falla %s, la estricta lanza y la de siempre sigue sin lanzar', async table => {
    fakeDb({ ...OK, [table]: { error: { message: 'boom' } } })
    await expect(getTagSequenceCoverageStrict('t1')).rejects.toThrow('boom')
    expect(Array.isArray(await getTagSequenceCoverage('t1'))).toBe(true)
  })
})
