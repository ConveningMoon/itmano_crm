import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import type { Database } from '@/lib/supabase/database.types'

// Node < 22 no trae WebSocket global y createClient lo exige al construirse.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ws = require('ws') as typeof WebSocket

// Fase 4: la migración 20261130120000_fase04_storage añade la detección de
// huérfanos de Storage (storage_reference_texts, find_storage_orphans,
// storage_orphans, refresh_storage_orphans) y tenant_storage_usage; la
// 20261201120000_fase04_storage_referencias, el mismo criterio por objeto
// (is_storage_object_referenced) y por lote (storage_objects_still_orphaned).
//
// Sube objetos reales a property-media y los referencia desde una propiedad de
// prueba: un mock no detectaría que la búsqueda por strpos deja de ver una forma
// de referencia (URL pública, ruta /api/img o espacios como %20).

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

const BUCKET = 'property-media'
const FUNCIONES: { nombre: string; args: Record<string, unknown> }[] = [
  { nombre: 'storage_reference_texts', args: {} },
  { nombre: 'find_storage_orphans', args: { min_age: '0 seconds' } },
  { nombre: 'refresh_storage_orphans', args: {} },
  { nombre: 'tenant_storage_usage', args: { p_tenant_id: 'tenant-rls-test-a' } },
  { nombre: 'is_storage_object_referenced', args: { p_bucket: 'property-media', p_name: 'x.webp' } },
  {
    nombre: 'storage_objects_still_orphaned',
    args: { p_bucket: 'property-media', p_names: ['x.webp'], min_age: '0 seconds' },
  },
]

describe.skipIf(!URL || !KEY || !ANON)('fase 4: huérfanos de Storage y uso por tenant', () => {
  const client = createClient<Database>(URL || 'http://localhost', KEY || 'x', {
    auth: { autoRefreshToken: false, persistSession: false },
    realtime: { transport: ws },
  })

  const corrida = randomUUID()
  const prefijo = `tests-fase04/${corrida}/`
  const rutas = {
    url:      `${prefijo}ref-url.webp`,
    api:      `${prefijo}ref-api.webp`,
    espacio:  `${prefijo}with space.webp`,
    huerfano: `${prefijo}orphan.webp`,
  }
  let tenantId = ''
  let rutaTenant = ''
  let propertyId: string | null = null
  const subidas: string[] = []
  const contenido = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])

  const publica = (ruta: string) =>
    `${URL}/storage/v1/object/public/${BUCKET}/${ruta.split('/').map(encodeURIComponent).join('/')}`

  async function subir(ruta: string) {
    const { error } = await client.storage.from(BUCKET)
      .upload(ruta, new Blob([contenido], { type: 'image/webp' }), { contentType: 'image/webp', upsert: false })
    expect(error?.message, `subida de ${ruta}`).toBeUndefined()
    subidas.push(ruta)
  }

  beforeAll(async () => {
    // Tenant y usuario de las fixtures de RLS; nunca se tocan datos reales.
    // Import dinámico: setup.ts crea su cliente al cargarse y fallaría sin variables.
    const { createFixtures, TENANT_A_ID } = await import('../rls/setup')
    await createFixtures()
    tenantId = TENANT_A_ID
    rutaTenant = `${tenantId}/tests-fase04/${corrida}/usage.webp`

    for (const ruta of [...Object.values(rutas), rutaTenant]) await subir(ruta)

    // Cada forma de referencia en una columna distinta de la misma fila.
    const { data, error } = await client.from('properties').insert({
      tenant_id:     tenantId,
      address:       'fase04 storage test',
      property_type: 'residential',
      image_url:     publica(rutas.url),
      gallery:       [`/api/img/${BUCKET}/${rutas.api}?w=640`, publica(rutaTenant)],
      floor_plans:   [publica(rutas.espacio)],
    }).select('id').single()
    expect(error?.message).toBeUndefined()
    propertyId = data?.id ?? null
  })

  afterAll(async () => {
    if (propertyId) await client.from('properties').delete().eq('id', propertyId)
    if (subidas.length) await client.storage.from(BUCKET).remove(subidas)
    const { cleanupFixtures } = await import('../rls/setup')
    await cleanupFixtures()
  })

  it('la referencia con espacio se guarda como %20', () => {
    expect(publica(rutas.espacio)).toContain('with%20space.webp')
  })

  it('find_storage_orphans sólo devuelve el objeto sin referencia', async () => {
    const { data, error } = await client.rpc('find_storage_orphans', { min_age: '0 seconds' })
    expect(error?.message).toBeUndefined()

    const filas = data ?? []
    const delPrefijo = filas.filter(f => f.name.startsWith(prefijo)).map(f => f.name)
    expect(delPrefijo).toEqual([rutas.huerfano])
    expect(filas.some(f => f.name === rutaTenant)).toBe(false)

    const huerfano = filas.find(f => f.name === rutas.huerfano)
    expect(huerfano?.bucket_id).toBe(BUCKET)
    expect(huerfano?.size_bytes).toBe(contenido.byteLength)
  })

  it('con min_age de 7 días los objetos recién subidos no cuentan', async () => {
    const { data, error } = await client.rpc('find_storage_orphans', { min_age: '7 days' })
    expect(error?.message).toBeUndefined()
    expect((data ?? []).some(f => f.name.startsWith(prefijo))).toBe(false)
  })

  it('refresh_storage_orphans reemplaza la tabla y devuelve conteo y bytes', async () => {
    const { data, error } = await client.rpc('refresh_storage_orphans')
    expect(error?.message).toBeUndefined()
    const [resumen] = data ?? []
    expect(typeof resumen?.orphans).toBe('number')
    expect(typeof resumen?.bytes).toBe('number')

    const { count, error: errCount } = await client.from('storage_orphans')
      .select('name', { count: 'exact', head: true })
    expect(errCount?.message).toBeUndefined()
    expect(count).toBe(resumen?.orphans)
  })

  it('tenant_storage_usage suma los bytes del tenant por bucket', async () => {
    const { data, error } = await client.rpc('tenant_storage_usage', { p_tenant_id: tenantId })
    expect(error?.message).toBeUndefined()
    const media = (data ?? []).find(f => f.bucket_id === BUCKET)
    expect(media?.objects).toBeGreaterThanOrEqual(1)
    expect(media?.bytes).toBeGreaterThanOrEqual(contenido.byteLength)
  })

  it('is_storage_object_referenced: URL pública, /api/img y espacios como %20', async () => {
    for (const [ruta, esperado] of [
      [rutas.url, true],
      [rutas.api, true],
      [rutas.espacio, true],
      [rutaTenant, true],
      [rutas.huerfano, false],
      [`${prefijo}no-existe.webp`, false],
    ] as const) {
      const { data, error } = await client.rpc('is_storage_object_referenced', {
        p_bucket: BUCKET,
        p_name: ruta,
      })
      expect(error?.message, ruta).toBeUndefined()
      expect(data, ruta).toBe(esperado)
    }
  })

  it('is_storage_object_referenced: templates/ y mockups/ de studio-images siempre cuentan', async () => {
    for (const [bucket, ruta, esperado] of [
      ['studio-images', `templates/${corrida}/thumb.png`, true],
      ['studio-images', `mockups/${corrida}/a.png`, true],
      ['studio-images', `${corrida}/templates/a.png`, false],
      [BUCKET, `templates/${corrida}/thumb.png`, false],
    ] as const) {
      const { data, error } = await client.rpc('is_storage_object_referenced', {
        p_bucket: bucket,
        p_name: ruta,
      })
      expect(error?.message, `${bucket}/${ruta}`).toBeUndefined()
      expect(data, `${bucket}/${ruta}`).toBe(esperado)
    }
  })

  it('storage_objects_still_orphaned devuelve sólo los revisados que siguen huérfanos', async () => {
    const revisados = [...Object.values(rutas), rutaTenant, `${prefijo}no-existe.webp`]
    const { data, error } = await client.rpc('storage_objects_still_orphaned', {
      p_bucket: BUCKET,
      p_names: revisados,
      min_age: '0 seconds',
    })
    expect(error?.message).toBeUndefined()
    expect(data).toEqual([rutas.huerfano])

    // Otro bucket: el mismo nombre no es ese objeto.
    const otro = await client.rpc('storage_objects_still_orphaned', {
      p_bucket: 'newsletter-media',
      p_names: revisados,
      min_age: '0 seconds',
    })
    expect(otro.error?.message).toBeUndefined()
    expect(otro.data).toEqual([])
  })

  it('storage_objects_still_orphaned respeta min_age', async () => {
    const { data, error } = await client.rpc('storage_objects_still_orphaned', {
      p_bucket: BUCKET,
      p_names: [rutas.huerfano],
      min_age: '7 days',
    })
    expect(error?.message).toBeUndefined()
    expect(data).toEqual([])
  })

  it('anon y authenticated no ejecutan las funciones ni leen storage_orphans', async () => {
    const { asUser, USER_A_EMAIL } = await import('../rls/setup')
    const anon = createClient(URL!, ANON!, {
      auth: { autoRefreshToken: false, persistSession: false },
      realtime: { transport: ws },
    })
    const autenticado = await asUser(USER_A_EMAIL)

    for (const [rol, c] of [['anon', anon], ['authenticated', autenticado]] as const) {
      for (const f of FUNCIONES) {
        const { error } = await c.rpc(f.nombre, f.args)
        expect(error?.code, `${rol} ejecutó ${f.nombre}`).toBe('42501')
      }
      const { error } = await c.from('storage_orphans').select('name').limit(1)
      expect(error?.code, `${rol} leyó storage_orphans`).toBe('42501')
    }
  })
})
