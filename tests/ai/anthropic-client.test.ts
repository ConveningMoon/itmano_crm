import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const report = vi.fn()
vi.mock('@/lib/services/ai-credit-alert', () => ({ reportAiCreditError: (...a: unknown[]) => report(...a) }))

import Anthropic from '@anthropic-ai/sdk'
import { isAnthropicCreditError, withAnthropicErrors } from '@/lib/ai/anthropic'

const CREDIT = 'Your credit balance is too low to access the Anthropic API.'
const mk = (status: number, message: string, type?: string) =>
  Anthropic.APIError.generate(status, { type: 'error', error: { type: type ?? 'invalid_request_error', message } }, message, new Headers())

beforeEach(() => report.mockClear())

describe('isAnthropicCreditError', () => {
  it('400 con mensaje de crédito', () => expect(isAnthropicCreditError(mk(400, CREDIT))).toBe(true))
  it('402 billing_error', () => expect(isAnthropicCreditError(mk(402, 'billing', 'billing_error'))).toBe(true))
  it('400 sin mensaje de crédito', () => expect(isAnthropicCreditError(mk(400, 'thinking not allowed'))).toBe(false))
  it.each([401, 403, 429, 500, 529])('%i nunca es crédito', (s) => {
    expect(isAnthropicCreditError(mk(s, CREDIT))).toBe(false)
  })
  it('errores que no son del SDK', () => {
    expect(isAnthropicCreditError(new Error(CREDIT))).toBe(false)
    expect(isAnthropicCreditError(null)).toBe(false)
  })
})

describe('withAnthropicErrors', () => {
  it('devuelve el resultado sin alertar', async () => {
    await expect(withAnthropicErrors('lead_fit', async () => 42)).resolves.toBe(42)
    expect(report).not.toHaveBeenCalled()
  })
  it('crédito: re-lanza el mismo error y alerta con la feature', async () => {
    const err = mk(400, CREDIT)
    await expect(withAnthropicErrors('email_draft', async () => { throw err })).rejects.toBe(err)
    expect(report).toHaveBeenCalledTimes(1)
    expect(report.mock.calls[0][0]).toBe('anthropic')
    expect(report.mock.calls[0][1]).toContain('email_draft')
  })
  it('otros errores: re-lanza el mismo objeto sin alertar', async () => {
    for (const err of [mk(429, 'rate'), mk(500, 'boom'), new Error('x')]) {
      await expect(withAnthropicErrors('lead_fit', async () => { throw err })).rejects.toBe(err)
    }
    expect(report).not.toHaveBeenCalled()
  })
  it('clasifica errores en streaming (rechaza tras empezar)', async () => {
    const err = mk(400, CREDIT)
    await expect(withAnthropicErrors('newsletter_draft', async () => {
      await Promise.resolve()
      await new Promise(r => setTimeout(r, 1))
      throw err
    })).rejects.toBe(err)
    expect(report).toHaveBeenCalledTimes(1)
  })
})
