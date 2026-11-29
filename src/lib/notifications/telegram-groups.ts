// Grupos de aviso de Telegram (spec fase 7, §2). Módulo puro: sin I/O.
// El usuario silencia grupos, no tipos; `account` siempre se entrega.

export const TELEGRAM_GROUPS = ['hot', 'replies', 'contacts', 'events', 'team', 'account'] as const
export type TelegramGroup = (typeof TELEGRAM_GROUPS)[number]

export const MUTABLE_TELEGRAM_GROUPS = ['hot', 'replies', 'contacts', 'events', 'team'] as const
export type MutableTelegramGroup = (typeof MUTABLE_TELEGRAM_GROUPS)[number]

export const TELEGRAM_GROUP_LABELS: Record<TelegramGroup, string> = {
  hot:      'Lead caliente',
  replies:  'Respuestas de email',
  contacts: 'Contactos y preguntas',
  events:   'Registros a eventos y open houses',
  team:     'Cambios del equipo',
  account:  'Cuenta y facturación',
}

/** Tipos del CHECK `notifications_type_check` (migración 054). Un test los compara. */
export const NOTIFICATION_TYPES = [
  'score_threshold', 'contact_form_question', 'lead_created', 'hot_lead',
  'lead_deleted', 'event_added', 'event_deleted', 'lm_added', 'lm_deleted',
  'contact_us', 'event_submission', 'email_replied',
  'subscription_request',
] as const

const GROUP_BY_TYPE: Record<(typeof NOTIFICATION_TYPES)[number], TelegramGroup> = {
  hot_lead:              'hot',
  score_threshold:       'hot',
  email_replied:         'replies',
  contact_us:            'contacts',
  contact_form_question: 'contacts',
  lead_created:          'contacts',
  event_submission:      'events',
  lead_deleted:          'team',
  event_added:           'team',
  event_deleted:         'team',
  lm_added:              'team',
  lm_deleted:            'team',
  subscription_request:  'account',
}

/** Grupo de un tipo de notificación; un tipo desconocido cae en `team`. */
export function telegramGroupOf(type: string): TelegramGroup {
  return (GROUP_BY_TYPE as Record<string, TelegramGroup>)[type] ?? 'team'
}

export function isMutableGroup(g: string): g is MutableTelegramGroup {
  return (MUTABLE_TELEGRAM_GROUPS as readonly string[]).includes(g)
}
