import { unstable_rethrow } from 'next/navigation'

type DismissResult = { ok: true } | { ok: false; error: string }

/** Ejecuta la acción de ocultar y devuelve el mensaje que hay que enseñar, o null. */
export async function dismissError(action: () => Promise<DismissResult>): Promise<string | null> {
  try {
    const res = await action()
    return res.ok ? null : res.error
  } catch (e) {
    // Un redirect (sesión caducada) llega como excepción y lo resuelve Next.
    unstable_rethrow(e)
    return 'No se pudo ocultar la tarjeta. Revisa tu conexión e inténtalo de nuevo.'
  }
}
