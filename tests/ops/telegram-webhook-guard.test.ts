import { describe, expect, it } from 'vitest'
import { webhookRegistration } from '@/lib/telegram/webhook-guard'

const prod = {
  VERCEL_ENV: 'production',
  VERCEL_PROJECT_PRODUCTION_URL: 'crm.example.com',
  TELEGRAM_BOT_TOKEN: 't',
  TELEGRAM_WEBHOOK_SECRET: 's',
}

describe('webhookRegistration', () => {
  it('rechaza preview', () => {
    const r = webhookRegistration({ ...prod, VERCEL_ENV: 'preview' })
    expect(r).toEqual({ allowed: false, reason: 'Sólo se registra desde el despliegue de producción de este proyecto (no en previews ni en local).' })
  })
  it('rechaza local (VERCEL_ENV ausente)', () => {
    const r = webhookRegistration({ ...prod, VERCEL_ENV: undefined })
    expect(r.allowed).toBe(false)
  })
  it('rechaza sin secreto', () => {
    expect(webhookRegistration({ ...prod, TELEGRAM_WEBHOOK_SECRET: '' })).toEqual({ allowed: false, reason: 'Falta TELEGRAM_WEBHOOK_SECRET.' })
  })
  it('rechaza sin token', () => {
    expect(webhookRegistration({ ...prod, TELEGRAM_BOT_TOKEN: undefined })).toEqual({ allowed: false, reason: 'Falta TELEGRAM_BOT_TOKEN.' })
  })
  it('rechaza sin dominio de producción', () => {
    expect(webhookRegistration({ ...prod, VERCEL_PROJECT_PRODUCTION_URL: undefined })).toEqual({ allowed: false, reason: 'Falta NEXT_PUBLIC_APP_URL o VERCEL_PROJECT_PRODUCTION_URL.' })
  })
  it('NEXT_PUBLIC_APP_URL gana sobre VERCEL_PROJECT_PRODUCTION_URL', () => {
    expect(webhookRegistration({ ...prod, VERCEL_PROJECT_PRODUCTION_URL: 'lm.example.com', NEXT_PUBLIC_APP_URL: 'https://app.example.com/' }))
      .toEqual({ allowed: true, url: 'https://app.example.com/api/webhooks/telegram' })
  })
  it('rechaza un dominio de páginas alojadas (VERCEL_PROJECT_PRODUCTION_URL es el dominio más corto)', () => {
    const r = webhookRegistration({ ...prod, VERCEL_PROJECT_PRODUCTION_URL: 'lm.example.com' })
    expect(r.allowed).toBe(false)
    if (!r.allowed) expect(r.reason).toContain('NEXT_PUBLIC_APP_URL')
  })
  it('rechaza NEXT_PUBLIC_APP_URL que no sea https', () => {
    expect(webhookRegistration({ ...prod, NEXT_PUBLIC_APP_URL: 'http://app.example.com' })).toEqual({ allowed: false, reason: 'NEXT_PUBLIC_APP_URL debe usar https.' })
  })
  it('rechaza NEXT_PUBLIC_APP_URL inválida', () => {
    expect(webhookRegistration({ ...prod, NEXT_PUBLIC_APP_URL: 'app.example.com' })).toEqual({ allowed: false, reason: 'NEXT_PUBLIC_APP_URL no es una URL válida.' })
  })
  it('en production arma la URL con VERCEL_PROJECT_PRODUCTION_URL', () => {
    expect(webhookRegistration(prod)).toEqual({ allowed: true, url: 'https://crm.example.com/api/webhooks/telegram' })
  })
})
