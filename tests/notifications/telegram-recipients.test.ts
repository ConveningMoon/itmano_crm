import { describe, it, expect } from 'vitest'
import { selectTelegramRecipients, type RecipientProfile } from '@/lib/notifications/telegram-recipients'

function p(over: Partial<RecipientProfile>): RecipientProfile {
  return { userId: 'u', chatId: '100', muted: [], scope: 'team', ownAgentId: null, ...over }
}

describe('selectTelegramRecipients', () => {
  it('owner y agente reciben un hot_lead del agente', () => {
    const r = selectTelegramRecipients({
      type: 'hot_lead', agentId: 'a1',
      agentUser: p({ userId: 'ua', chatId: '1' }),
      owners: [p({ userId: 'uo', chatId: '2' })],
    })
    expect(r).toEqual(['1', '2'])
  })

  it('deduplica si el agente es el owner', () => {
    const me = p({ chatId: '1', ownAgentId: 'a1' })
    expect(selectTelegramRecipients({ type: 'hot_lead', agentId: 'a1', agentUser: me, owners: [me] })).toEqual(['1'])
  })

  it('dos owners reciben los dos', () => {
    const r = selectTelegramRecipients({
      type: 'event_added', agentId: null, agentUser: null,
      owners: [p({ chatId: '1' }), p({ chatId: '2' })],
    })
    expect(r).toEqual(['1', '2'])
  })

  it('grupo silenciado no recibe', () => {
    const r = selectTelegramRecipients({
      type: 'hot_lead', agentId: 'a1',
      agentUser: p({ chatId: '1', muted: ['hot'] }),
      owners: [p({ chatId: '2', muted: ['hot'] })],
    })
    expect(r).toEqual([])
  })

  it('owner mine no recibe el lead de otro agente', () => {
    const r = selectTelegramRecipients({
      type: 'hot_lead', agentId: 'a1', agentUser: null,
      owners: [p({ chatId: '2', scope: 'mine', ownAgentId: 'a9' })],
    })
    expect(r).toEqual([])
  })

  it('owner mine recibe su propio lead', () => {
    const r = selectTelegramRecipients({
      type: 'hot_lead', agentId: 'a9', agentUser: null,
      owners: [p({ chatId: '2', scope: 'mine', ownAgentId: 'a9' })],
    })
    expect(r).toEqual(['2'])
  })

  it('owner mine recibe un aviso de equipo (agentId null)', () => {
    const r = selectTelegramRecipients({
      type: 'event_added', agentId: null, agentUser: null,
      owners: [p({ chatId: '2', scope: 'mine' })],
    })
    expect(r).toEqual(['2'])
  })

  it('subscription_request llega aunque account esté en muted y el scope sea mine', () => {
    const r = selectTelegramRecipients({
      type: 'subscription_request', agentId: 'a1', agentUser: null,
      owners: [p({ chatId: '2', scope: 'mine', ownAgentId: 'a9', muted: ['account', 'team'] })],
    })
    expect(r).toEqual(['2'])
  })

  it('chat vacío o con espacios se descarta', () => {
    const r = selectTelegramRecipients({
      type: 'hot_lead', agentId: null,
      agentUser: p({ chatId: '   ' }),
      owners: [p({ chatId: null }), p({ chatId: ' 7 ' })],
    })
    expect(r).toEqual(['7'])
  })
})
