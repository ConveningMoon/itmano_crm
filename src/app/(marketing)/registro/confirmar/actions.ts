'use server'

import { redirect, RedirectType } from 'next/navigation'
import { after } from 'next/server'
import { checkBotId } from 'botid/server'
import { createCheckoutTransaction } from '@/lib/paddle/checkout'
import { confirmSignupCore, type ConfirmError } from '@/lib/signup/confirm'
import { notifySignup } from '@/lib/signup/notify'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

// Con éxito no devuelve nada: redirige.
export async function confirmSignup(token: string): Promise<{ error: ConfirmError }> {
  // Sin veredicto de BotID no se sigue; la solicitud no se ha tocado.
  try {
    const { isBot } = await checkBotId()
    if (isBot) {
      console.warn(JSON.stringify({ service: 'signup', result: 'bot_rejected', step: 'confirm' }))
      return { error: 'retry' }
    }
  } catch (e) {
    console.error(JSON.stringify({ service: 'signup', error: 'botid_failed', step: 'confirm', detail: e instanceof Error ? e.message : 'unknown' }))
    return { error: 'retry' }
  }

  const result = await confirmSignupCore(token, {
    db:            createAdminClient(),
    createSession: openSession,
    startCheckout: createCheckoutTransaction,
    notify:        async text => { after(() => notifySignup(text)) },
  })
  if (!result.ok) return { error: result.error }

  // replace: el historial no conserva la URL con el token.
  redirect(result.redirectTo, RedirectType.replace)
}

// El magic link se pide y se verifica en el servidor: su token no viaja en una
// URL ni en un correo. Las cookies las escribe el cliente SSR.
async function openSession(email: string, userId: string): Promise<void> {
  const { data: link, error: linkError } = await createAdminClient().auth.admin.generateLink({ type: 'magiclink', email })
  const tokenHash = link?.properties?.hashed_token
  if (linkError || !tokenHash) throw new Error(`generateLink: ${linkError?.message ?? 'sin hashed_token'}`)

  const supabase = await createClient()
  const { data, error } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash })
  if (error || !data.session) throw new Error(`verifyOtp: ${error?.message ?? 'sin sesión'}`)
  if (data.session.user.id !== userId) {
    // `local`: cierra sólo la sesión recién abierta, no las demás de esa persona.
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
    if (signOutError) {
      console.error(JSON.stringify({ service: 'signup', error: 'signout_failed', step: 'owner_mismatch', detail: signOutError.message.slice(0, 500) }))
    }
    throw new Error('verifyOtp: la sesión es de otro usuario')
  }
}
