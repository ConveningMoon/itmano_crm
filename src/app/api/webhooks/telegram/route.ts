import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { handleTelegramUpdate } from '@/lib/telegram/handle-update'

// Webhook del bot de Telegram (spec fase 7 §4). Telegram firma cada entrega con
// la cabecera x-telegram-bot-api-secret-token. La respuesta lleva el mensaje en
// el cuerpo (Telegram lo ejecuta como llamada a la API), así no hacemos fetch.

function secretMatches(received: string | null, expected: string): boolean {
  if (!received) return false
  const a = Buffer.from(received)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function empty() {
  return new NextResponse(null, { status: 200 })
}

export async function POST(request: NextRequest) {
  // Mismo trim que registerTelegramWebhook (admin/operacion/actions.ts): el
  // secreto registrado en Telegram es el valor recortado, y un salto de línea
  // pegado en la variable de entorno no debe rechazar cada entrega.
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim()
  if (!secret) {
    console.error(JSON.stringify({ service: 'telegram-webhook', error: 'TELEGRAM_WEBHOOK_SECRET not configured' }))
    return new NextResponse(null, { status: 503 })
  }
  if (!secretMatches(request.headers.get('x-telegram-bot-api-secret-token'), secret)) {
    return new NextResponse(null, { status: 401 })
  }

  let update: unknown
  try {
    update = await request.json()
  } catch {
    return empty()
  }

  try {
    const result = await handleTelegramUpdate(createAdminClient(), update)
    if (!result) return empty()
    return NextResponse.json(result, { status: 200 })
  } catch (e) {
    console.error(JSON.stringify({ service: 'telegram-webhook', error: e instanceof Error ? e.message : 'unknown' }))
    return empty()
  }
}
