// Correos del registro autoservicio (fase 8). PUROS: arman asunto, html y
// texto; quien los envía es send.ts. Mismo estilo que los
// Magic Links (renderLinkEmail de send-email-hook.ts), porque salen del mismo
// remitente y la persona los ve uno detrás del otro.

import { renderLinkEmail } from '@/lib/auth/send-email-hook'

export interface SignupEmailContent {
  subject: string
  html:    string
  text:    string
}

/** "Confirma tu correo": el enlace lleva a /registro/confirmar, que crea la cuenta con un botón. */
export function signupConfirmEmail({ businessName, url }: { businessName: string; url: string }): SignupEmailContent {
  return renderLinkEmail(
    {
      subject: `Confirma tu correo para crear la cuenta de ${businessName} en ITMANO`,
      lead:    'Usa este botón para confirmar tu correo y crear tu cuenta. El enlace vence en 24 horas.',
      button:  'Crear mi cuenta',
      note:    'Si no fuiste tú, ignora este correo: no se creará ninguna cuenta.',
    },
    url,
  )
}

/**
 * Para un correo que ya tiene cuenta. El formulario responde lo mismo en los
 * dos casos (no revela quién tiene cuenta); la diferencia sólo la ve el dueño
 * del buzón.
 */
export function signupExistingAccountEmail({ loginUrl }: { loginUrl: string }): SignupEmailContent {
  return renderLinkEmail(
    {
      subject: 'Ya tienes una cuenta en ITMANO',
      lead:    'Ya existe una cuenta de ITMANO con este correo. Entra con tu enlace de acceso de siempre.',
      button:  'Iniciar sesión',
      note:    'Si no intentaste registrarte, ignora este correo: tu cuenta sigue igual.',
    },
    loginUrl,
  )
}
