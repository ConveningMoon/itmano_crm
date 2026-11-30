import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { TelegramStatus } from '@/lib/data/telegram'

// Las acciones son de servidor: aquí sólo importa qué pinta la tarjeta en cada
// estado. Ninguna se llama durante el render.
vi.mock('@/app/(dashboard)/settings/telegram-actions', () => ({
  getTelegramStatus:         vi.fn(),
  createTelegramLink:        vi.fn(),
  sendTelegramTest:          vi.fn(),
  disconnectTelegram:        vi.fn(),
  updateTelegramPreferences: vi.fn(),
}))

const { TelegramSection } = await import('@/app/(dashboard)/settings/telegram-section')

const base: TelegramStatus = {
  configured:      true,
  connected:       false,
  linkedAt:        null,
  muted:           [],
  scope:           'team',
  role:            'agent',
  isProductionEnv: true,
}

const render = (over: Partial<TelegramStatus>) =>
  renderToStaticMarkup(<TelegramSection initialStatus={{ ...base, ...over }} />)

const switches = (html: string) => html.match(/<button[^>]*role="switch"[^>]*>/g) ?? []

describe('TelegramSection', () => {
  it('desconectado muestra Conectar Telegram', () => {
    const html = render({})
    expect(html).toContain('Conectar Telegram')
    expect(html).not.toContain('Enviar aviso de prueba')
    expect(switches(html)).toHaveLength(0)
  })

  it('conectado muestra los cinco interruptores y Cuenta deshabilitado', () => {
    const html = render({ connected: true, linkedAt: '2026-11-20T15:00:00.000Z', muted: ['team'] })
    expect(html).toContain('Conectado desde')
    expect(html).toContain('Enviar aviso de prueba')
    expect(html).toContain('Desconectar')
    expect(html).not.toContain('Conectar Telegram')

    const all = switches(html)
    expect(all).toHaveLength(6)
    for (const label of ['Lead caliente', 'Respuestas de email', 'Contactos y preguntas', 'Registros a eventos y open houses', 'Cambios del equipo']) {
      const sw = all.find(s => s.includes(`aria-label="${label}"`))
      expect(sw, label).toBeDefined()
      expect(sw).not.toContain('disabled')
    }
    // Silenciado: el interruptor sale apagado.
    expect(all.find(s => s.includes('aria-label="Cambios del equipo"'))).toContain('aria-checked="false"')
    expect(all.find(s => s.includes('aria-label="Lead caliente"'))).toContain('aria-checked="true"')

    const cuenta = all.find(s => s.includes('aria-label="Cuenta y facturación"'))
    expect(cuenta).toContain('aria-checked="true"')
    expect(cuenta).toContain('disabled')
  })

  it('el agente no ve el selector de alcance y el owner sí', () => {
    const agente = render({ connected: true, role: 'agent' })
    expect(agente).not.toContain('Sólo mis leads')
    expect(agente).not.toContain('Todo el equipo')

    const owner = render({ connected: true, role: 'agent_owner', scope: 'mine' })
    expect(owner).toContain('Todo el equipo')
    expect(owner).toContain('Sólo mis leads')
    expect(owner).toMatch(/value="mine"[^>]*checked|checked[^>]*value="mine"/)
  })

  it('super_admin no ve preferencias', () => {
    const html = render({ connected: true, role: 'super_admin' })
    expect(html).toContain('Aquí recibes las alertas de la plataforma.')
    expect(html).toContain('Enviar aviso de prueba')
    expect(switches(html)).toHaveLength(0)
    expect(html).not.toContain('Sólo mis leads')
  })

  it('configured false no ofrece conectar', () => {
    const html = render({ configured: false })
    expect(html).not.toContain('Conectar Telegram')
    expect(html).toContain('no está configurado')
  })

  it('fuera de producción avisa del bot de pruebas', () => {
    expect(render({ isProductionEnv: false })).toContain('Este entorno usa el bot de pruebas.')
    expect(render({ isProductionEnv: true })).not.toContain('bot de pruebas')
  })
})
