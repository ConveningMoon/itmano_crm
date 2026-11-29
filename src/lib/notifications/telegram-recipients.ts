import { telegramGroupOf } from './telegram-groups'

// Quién recibe cada aviso de Telegram (spec fase 7, §3). Módulo puro: sin I/O.

export interface RecipientProfile {
  userId: string
  chatId: string | null
  muted: string[]
  scope: 'team' | 'mine'
  /** `agents.id` de este usuario, si tiene ficha de agente. */
  ownAgentId: string | null
}

/**
 * Chat IDs únicos a los que enviar, con el agente primero.
 * - Grupo `account`: se ignoran `muted` y `scope`.
 * - Sin chat o con el grupo silenciado: se descarta.
 * - Owner con `scope = 'mine'`: sólo avisos de equipo (`agentId` null) o de sus
 *   propios leads. El agente asignado no aplica `scope`.
 */
export function selectTelegramRecipients(input: {
  type: string
  agentId: string | null
  agentUser: RecipientProfile | null
  owners: RecipientProfile[]
}): string[] {
  const group = telegramGroupOf(input.type)
  const isAccount = group === 'account'
  const chatIds: string[] = []

  const add = (p: RecipientProfile, applyScope: boolean) => {
    const chat = p.chatId?.trim()
    if (!chat) return
    if (!isAccount && p.muted.includes(group)) return
    if (
      !isAccount && applyScope && p.scope === 'mine' &&
      input.agentId !== null && input.agentId !== p.ownAgentId
    ) return
    if (!chatIds.includes(chat)) chatIds.push(chat)
  }

  if (input.agentUser) add(input.agentUser, false)
  for (const owner of input.owners) add(owner, true)
  return chatIds
}
