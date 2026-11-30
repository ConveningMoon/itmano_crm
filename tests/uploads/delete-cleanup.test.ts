import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Fase 4, "Borrar al borrar": al borrar un agente, un canal o una imagen del
// Estudio se limpian sus archivos de Storage — sin romper una edición de
// newsletter que copió la URL, y sin que un fallo de Storage tumbe la acción.

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }))
vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/paddle/manage', () => ({ scheduleItemsReconcile: vi.fn() }))
vi.mock('@/lib/studio/agent-photo', () => ({ detectCutout: vi.fn(async () => false) }))
vi.mock('@/lib/images/convert', () => ({
  convertImageToWebp: vi.fn(async () => Buffer.from('webp')),
  webpBlob: vi.fn(() => new Blob(['webp'], { type: 'image/webp' })),
}))
vi.mock('@/lib/studio/generate', () => ({
  generateStudioImage: vi.fn(), recomposeStudioImage: vi.fn(), renderTemplatePiece: vi.fn(),
}))
vi.mock('@/lib/data/studio-templates', () => ({ listTemplates: vi.fn() }))
vi.mock('@/lib/data/studio', () => ({ STUDIO_BUCKET: 'studio-images', getStudioImage: vi.fn() }))

import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { createAdminClient } from '@/lib/supabase/admin'
import { getStudioImage } from '@/lib/data/studio'
import { deleteAgent, updateAgentCoverPhoto, removeAgentCoverPhoto } from '@/app/(dashboard)/settings/actions'
import { deleteChannelPermanently } from '@/app/(dashboard)/sources/actions'
import { deleteStudioImage } from '@/app/(dashboard)/studio/actions'

const ctxMock   = getCurrentTenantContext as unknown as ReturnType<typeof vi.fn>
const adminMock = createAdminClient as unknown as ReturnType<typeof vi.fn>
const imageMock = getStudioImage as unknown as ReturnType<typeof vi.fn>

const BASE = 'https://proj.supabase.co/storage/v1/object/public'
const COVER_PATH = 't1/agents/a2/cover-old.webp'
const COVER_URL  = `${BASE}/tenant-assets/${COVER_PATH}`

interface Call { table: string; op: string; filters: Array<[string, string, unknown]>; payload?: unknown }
type Result = { data: unknown; error: { message: string } | null }
type Handler = (call: Call) => Result

// Cliente falso: cada `from()` registra la operación con sus filtros y resuelve
// con lo que devuelva el handler de esa tabla (por defecto, vacío y sin error).
function fakeDb(opts: {
  tables?: Record<string, Handler>
  removeError?: { message: string } | null
  removeThrows?: boolean
} = {}) {
  const calls: Call[] = []
  const removed: Array<{ bucket: string; paths: string[] }> = []
  const resolve = (call: Call): Result => opts.tables?.[call.table]?.(call) ?? { data: null, error: null }

  const db = {
    from(table: string) {
      const call: Call = { table, op: 'select', filters: [] }
      calls.push(call)
      const chain: Record<string, unknown> = {
        select: () => chain,
        insert: (p: unknown) => { call.op = 'insert'; call.payload = p; return chain },
        update: (p: unknown) => { call.op = 'update'; call.payload = p; return chain },
        delete: () => { call.op = 'delete'; return chain },
        eq:    (c: string, v: unknown) => { call.filters.push(['eq', c, v]); return chain },
        neq:   (c: string, v: unknown) => { call.filters.push(['neq', c, v]); return chain },
        like:  (c: string, v: unknown) => { call.filters.push(['like', c, v]); return chain },
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => resolve(call),
        then: (res: (v: Result) => unknown, rej?: (e: unknown) => unknown) =>
          Promise.resolve(resolve(call)).then(res, rej),
      }
      return chain
    },
    storage: {
      from(bucket: string) {
        return {
          remove: async (paths: string[]) => {
            removed.push({ bucket, paths })
            if (opts.removeThrows) throw new Error('storage caído')
            return { data: null, error: opts.removeError ?? null }
          },
          upload: async () => ({ data: null, error: null }),
          getPublicUrl: (path: string) => ({ data: { publicUrl: `${BASE}/${bucket}/${path}` } }),
        }
      },
    },
    auth: { admin: { deleteUser: vi.fn(async () => ({ error: null })) } },
  }
  adminMock.mockReturnValue(db)
  return { calls, removed }
}

const has = (call: Call, col: string, v: unknown) => call.filters.some(([, c, val]) => c === col && val === v)

// Ediciones del tenant: `referenced` decide si alguna usa la URL buscada.
function editions(referenced: boolean): Handler {
  return () => ({ data: referenced ? [{ id: 'e1' }] : [], error: null })
}

let errSpy: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.clearAllMocks()
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => errSpy.mockRestore())

// ─── Agentes ─────────────────────────────────────────────────────────────────

function agentTables(referenced: boolean, cover: string | null = COVER_URL): Record<string, Handler> {
  return {
    agents: (call) => {
      if (call.op !== 'select') return { data: null, error: null }
      if (has(call, 'user_id', 'owner-u')) return { data: { id: 'a1' }, error: null }
      return { data: { id: 'a2', user_id: null, active: true, cover_photo_url: cover }, error: null }
    },
    user_profiles: () => ({ data: { id: 'owner-u' }, error: null }),
    newsletter_editions: editions(referenced),
  }
}

describe('deleteAgent', () => {
  beforeEach(() => {
    ctxMock.mockResolvedValue({ user_id: 'su', role: 'super_admin', tenant_id: 't1', agent_id: null })
  })

  it('borra la portada del agente si ninguna edición la usa', async () => {
    const db = fakeDb({ tables: agentTables(false) })
    const r = await deleteAgent('a2')
    expect(r).toEqual({ ok: true, reassignedTo: 'a1' })
    expect(db.removed).toEqual([{ bucket: 'tenant-assets', paths: [COVER_PATH] }])

    const lookup = db.calls.find(c => c.table === 'newsletter_editions')!
    expect(has(lookup, 'tenant_id', 't1')).toBe(true)
    expect(has(lookup, 'author_avatar_url', COVER_URL)).toBe(true)
  })

  it('lee la portada antes de borrar la fila del agente', async () => {
    const db = fakeDb({ tables: agentTables(false) })
    await deleteAgent('a2')
    const ops = db.calls.filter(c => c.table === 'agents' || c.table === 'newsletter_editions')
    const deleteIdx = ops.findIndex(c => c.table === 'agents' && c.op === 'delete')
    const lookupIdx = ops.findIndex(c => c.table === 'newsletter_editions')
    expect(deleteIdx).toBeGreaterThan(-1)
    expect(lookupIdx).toBeGreaterThan(deleteIdx)
  })

  it('conserva la portada si una edición la tiene en su firma', async () => {
    const db = fakeDb({ tables: agentTables(true) })
    const r = await deleteAgent('a2')
    expect(r.ok).toBe(true)
    expect(db.removed).toEqual([])
  })

  it('conserva la portada si la consulta de ediciones falla', async () => {
    const tables = agentTables(false)
    tables.newsletter_editions = () => ({ data: null, error: { message: 'timeout' } })
    const db = fakeDb({ tables })
    expect((await deleteAgent('a2')).ok).toBe(true)
    expect(db.removed).toEqual([])
  })

  it('un error de Storage se registra y el borrado sigue siendo un éxito', async () => {
    const db = fakeDb({ tables: agentTables(false), removeError: { message: 'boom' } })
    const r = await deleteAgent('a2')
    expect(r.ok).toBe(true)
    expect(db.removed).toHaveLength(1)
    expect(errSpy).toHaveBeenCalled()
    expect(JSON.parse(errSpy.mock.calls[0][0] as string)).toMatchObject({ error: 'boom' })
  })

  it('una excepción de Storage tampoco tumba el borrado', async () => {
    fakeDb({ tables: agentTables(false), removeThrows: true })
    expect((await deleteAgent('a2')).ok).toBe(true)
    expect(errSpy).toHaveBeenCalled()
  })

  it('sin portada no consulta ediciones ni Storage', async () => {
    const db = fakeDb({ tables: agentTables(false, null) })
    expect((await deleteAgent('a2')).ok).toBe(true)
    expect(db.calls.some(c => c.table === 'newsletter_editions')).toBe(false)
    expect(db.removed).toEqual([])
  })
})

describe('portada del agente: reemplazar y quitar', () => {
  beforeEach(() => {
    ctxMock.mockResolvedValue({ user_id: 'u1', role: 'agent_owner', tenant_id: 't1', agent_id: 'a1' })
  })

  function coverForm(): FormData {
    const fd = new FormData()
    fd.set('agentId', 'a2')
    fd.set('file', new File([new Uint8Array(10)], 'foto.png', { type: 'image/png' }))
    return fd
  }

  it('al reemplazar borra la anterior si nadie la usa', async () => {
    const db = fakeDb({ tables: agentTables(false) })
    const r = await updateAgentCoverPhoto(coverForm())
    expect(r.ok).toBe(true)
    expect(db.removed).toEqual([{ bucket: 'tenant-assets', paths: [COVER_PATH] }])
  })

  it('al reemplazar conserva la anterior si una edición la usa', async () => {
    const db = fakeDb({ tables: agentTables(true) })
    const r = await updateAgentCoverPhoto(coverForm())
    expect(r.ok).toBe(true)
    expect(db.removed).toEqual([])
  })

  it('al quitar borra la anterior si nadie la usa', async () => {
    const db = fakeDb({ tables: agentTables(false) })
    expect(await removeAgentCoverPhoto('a2')).toEqual({ ok: true })
    expect(db.removed).toEqual([{ bucket: 'tenant-assets', paths: [COVER_PATH] }])
  })

  it('al quitar conserva la anterior si una edición la usa', async () => {
    const db = fakeDb({ tables: agentTables(true) })
    expect(await removeAgentCoverPhoto('a2')).toEqual({ ok: true })
    expect(db.removed).toEqual([])
  })
})

// ─── Canales ─────────────────────────────────────────────────────────────────

describe('deleteChannelPermanently', () => {
  const hosted = (p: string) => `${BASE}/tenant-assets/${p}`
  const page = {
    headline: 'Guía',
    cover_image_url:      hosted('t9/hosted/cover.webp'),
    background_image_url: hosted('t9/hosted/bg.webp'),
    agent_intro: { photo_url: hosted('t9/agents/a1/cover-x.webp') },  // portada del agente: no es de la página
    testimonials: [
      { name: 'Ana', quote: 'Bien', photo_url: hosted('t9/hosted/ana.webp') },
      { name: 'Luis', quote: 'Muy bien', photo_url: hosted('t1/hosted/otro-tenant.webp') },
      { name: 'Eva', quote: 'Genial', photo_url: 'https://example.com/eva.jpg' },
    ],
  }

  function channelTables(): Record<string, Handler> {
    return {
      acquisition_channels: (call) => call.op === 'select'
        ? { data: { id: 'ch1', name: 'Guía', channel_type: 'lead_magnet', tenant_id: 't9', archived_at: '2026-11-01', hosted_page: page }, error: null }
        : { data: null, error: null },
    }
  }

  it('super_admin sin tenant: borra las imágenes bajo el prefijo del tenant del canal', async () => {
    ctxMock.mockResolvedValue({ user_id: 'su', role: 'super_admin', tenant_id: null, agent_id: null })
    const db = fakeDb({ tables: channelTables() })
    expect(await deleteChannelPermanently('ch1')).toEqual({ ok: true })
    expect(db.removed).toEqual([{
      bucket: 'tenant-assets',
      paths: ['t9/hosted/cover.webp', 't9/hosted/bg.webp', 't9/hosted/ana.webp'],
    }])
    const del = db.calls.find(c => c.table === 'acquisition_channels' && c.op === 'delete')!
    expect(has(del, 'tenant_id', 't9')).toBe(true)
  })

  it('borra las imágenes después de borrar el canal', async () => {
    ctxMock.mockResolvedValue({ user_id: 'u1', role: 'agent_owner', tenant_id: 't9', agent_id: 'a1' })
    const db = fakeDb({
      tables: {
        acquisition_channels: (call) => call.op === 'delete'
          ? { data: null, error: { message: 'fk' } }
          : channelTables().acquisition_channels(call),
      },
    })
    const r = await deleteChannelPermanently('ch1')
    expect(r).toEqual({ ok: false, error: 'fk' })
    expect(db.removed).toEqual([])
  })

  it('un error de Storage se registra y el borrado sigue siendo un éxito', async () => {
    ctxMock.mockResolvedValue({ user_id: 'u1', role: 'agent_owner', tenant_id: 't9', agent_id: 'a1' })
    const db = fakeDb({ tables: channelTables(), removeError: { message: 'boom' } })
    expect(await deleteChannelPermanently('ch1')).toEqual({ ok: true })
    expect(db.removed).toHaveLength(1)
    expect(JSON.parse(errSpy.mock.calls[0][0] as string)).toMatchObject({ tenant_id: 't9', error: 'boom' })
  })
})

// ─── Estudio ─────────────────────────────────────────────────────────────────

describe('deleteStudioImage', () => {
  const image = {
    id: 'img1', tenant_id: 't1',
    reference_paths: ['t1/ref-1.png'], background_path: 't1/bg-1.png', rendered_path: 't1/final-1.png',
  }

  beforeEach(() => {
    ctxMock.mockResolvedValue({ user_id: 'su', role: 'super_admin', tenant_id: 't1', agent_id: null })
    imageMock.mockResolvedValue(image)
  })

  it('borra todos sus archivos si ninguna edición la usa de portada', async () => {
    const db = fakeDb({ tables: { newsletter_editions: editions(false) } })
    expect(await deleteStudioImage('img1')).toEqual({ ok: true, data: { id: 'img1' } })
    expect(db.removed).toEqual([{ bucket: 'studio-images', paths: ['t1/ref-1.png', 't1/bg-1.png', 't1/final-1.png'] }])

    const lookup = db.calls.find(c => c.table === 'newsletter_editions')!
    expect(has(lookup, 'tenant_id', 't1')).toBe(true)
    expect(has(lookup, 'cover_image_url', '%/studio-images/t1/final-1.png')).toBe(true)
  })

  it('conserva la imagen final si una edición la usa de portada', async () => {
    const db = fakeDb({ tables: { newsletter_editions: editions(true) } })
    expect((await deleteStudioImage('img1')).ok).toBe(true)
    expect(db.removed).toEqual([{ bucket: 'studio-images', paths: ['t1/ref-1.png', 't1/bg-1.png'] }])
    // La fila sí se borra: la biblioteca deja de listarla.
    expect(db.calls.some(c => c.table === 'studio_images' && c.op === 'delete')).toBe(true)
  })

  it('si la fila no se borra, no toca Storage', async () => {
    const db = fakeDb({
      tables: {
        newsletter_editions: editions(false),
        studio_images: () => ({ data: null, error: { message: 'rls' } }),
      },
    })
    expect((await deleteStudioImage('img1')).ok).toBe(false)
    expect(db.removed).toEqual([])
  })

  it('un error de Storage se registra y el borrado sigue siendo un éxito', async () => {
    fakeDb({ tables: { newsletter_editions: editions(false) }, removeError: { message: 'boom' } })
    expect((await deleteStudioImage('img1')).ok).toBe(true)
    expect(JSON.parse(errSpy.mock.calls[0][0] as string)).toMatchObject({ service: 'studio-image-cleanup', error: 'boom' })
  })
})
