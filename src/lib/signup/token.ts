import 'server-only'
import { createHash, randomBytes } from 'node:crypto'

// Token del enlace "Confirma tu correo". El correo lleva el token; la base sólo
// guarda su sha256 (signup_requests.token_hash), así que una lectura de la
// tabla no sirve para confirmar una solicitud ajena.

export function hashSignupToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** 32 bytes aleatorios en base64url: cabe en una URL sin codificar. */
export function newSignupToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: hashSignupToken(token) }
}
