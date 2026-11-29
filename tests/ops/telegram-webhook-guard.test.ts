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
    expect(webhookRegistration({ ...prod, VERCEL_PROJECT_PRODUCTION_URL: undefined })).toEqual({ allowed: false, reason: 'Falta VERCEL_PROJECT_PRODUCTION_URL.' })
  })
  it('en production arma la URL con VERCEL_PROJECT_PRODUCTION_URL', () => {
    expect(webhookRegistration(prod)).toEqual({ allowed: true, url: 'https://crm.example.com/api/webhooks/telegram' })
  })
})
