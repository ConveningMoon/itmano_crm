'use server'

import { headers } from 'next/headers'
import { checkBotId } from 'botid/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { clientIpFromHeaders } from '@/lib/security/public-rate-limit'
import { handleSignupRequest, SIGNUP_GENERIC_ERROR, type SignupInput, type SignupResult } from '@/lib/signup/request'
import { sendSignupEmail } from '@/lib/signup/send'

export async function requestSignup(input: SignupInput): Promise<SignupResult> {
  // checkBotId lanza si no hay token OIDC o si BotID no responde: sin veredicto
  // no se sigue. En `next dev` siempre devuelve humano.
  try {
    const { isBot } = await checkBotId()
    if (isBot) {
      console.warn(JSON.stringify({ service: 'signup', result: 'bot_rejected' }))
      return { ok: false, error: SIGNUP_GENERIC_ERROR }
    }
  } catch (e) {
    console.error(JSON.stringify({ service: 'signup', error: 'botid_failed', detail: e instanceof Error ? e.message : 'unknown' }))
    return { ok: false, error: SIGNUP_GENERIC_ERROR }
  }

  const ip = clientIpFromHeaders(await headers())
  return handleSignupRequest(input, { ip, db: createAdminClient(), send: sendSignupEmail })
}
