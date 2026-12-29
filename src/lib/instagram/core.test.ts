import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  assertInstagramWindow,
  buildAuthorizeUrl,
  buildInstagramSendRequest,
  missingInstagramScopes,
  parseInstagramWebhook,
  parseTokenInspection,
  selectInstagramAccount,
  signOAuthState,
  verifyInstagramSignature,
  verifyOAuthState,
} from './core'

const env = {
  appId: '123',
  appSecret: 'secret',
  configId: 'config-1',
  redirectUri: 'https://wacrm-b5ho.netlify.app/api/instagram/callback',
  verifyToken: 'verify',
}

describe('Instagram OAuth state', () => {
  it('builds Unified Login dialog URL with config_id and no scopes', () => {
    const url = new URL(buildAuthorizeUrl(env, 'state-token'))
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/dialog/oauth')
    expect(url.searchParams.get('client_id')).toBe('123')
    expect(url.searchParams.get('config_id')).toBe('config-1')
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('prompt')).toBe('login')
    expect(url.searchParams.get('scope')).toBeNull()
    expect(url.searchParams.get('state')).toBe('state-token')
  })

  it('round-trips signed state and rejects tampering/expiry', () => {
    const state = { accountId: 'a', userId: 'u', nonce: 'n', expiresAt: 2_000 }
    const token = signOAuthState(state, 'secret')
    expect(verifyOAuthState(token, 'secret', 1_000)).toEqual(state)
    expect(verifyOAuthState(`${token}x`, 'secret', 1_000)).toBeNull()
    expect(verifyOAuthState(token, 'secret', 3_000)).toBeNull()
  })
})

describe('Instagram webhook', () => {
  it('verifies HMAC signature', () => {
    const body = '{"object":"instagram"}'
    const sig =
      'sha256=' + crypto.createHmac('sha256', 'secret').update(body).digest('hex')
    expect(verifyInstagramSignature(body, sig, 'secret')).toBe(true)
    expect(verifyInstagramSignature(body, 'sha256=bad', 'secret')).toBe(false)
    expect(verifyInstagramSignature(body, null, 'secret')).toBe(false)
  })

  it('parses direct messages without guessing message-request status', () => {
    const events = parseInstagramWebhook({
      object: 'instagram',
      entry: [
        {
          id: 'business-1',
          messaging: [
            {
              sender: { id: 'customer-1' },
              recipient: { id: 'business-1' },
              timestamp: 1_767_000_000_000,
              message: { mid: 'mid-1', text: 'Oi' },
            },
          ],
        },
      ],
    })
    expect(events).toEqual([
      expect.objectContaining({
        kind: 'message',
        messageId: 'mid-1',
        isMessageRequest: null,
        text: 'Oi',
      }),
    ])
  })

  it('parses comments with media and parent context', () => {
    const events = parseInstagramWebhook({
      object: 'instagram',
      entry: [
        {
          id: 'business-1',
          time: 1_767_000_000,
          changes: [
            {
              field: 'comments',
              value: {
                id: 'comment-1',
                parent_id: 'comment-0',
                text: 'Qual o valor?',
                from: { id: 'customer-1', username: 'cliente' },
                media: { id: 'media-1' },
              },
            },
          ],
        },
      ],
    })
    expect(events).toEqual([
      expect.objectContaining({
        kind: 'comment',
        commentId: 'comment-1',
        mediaId: 'media-1',
        parentCommentId: 'comment-0',
        username: 'cliente',
      }),
    ])
  })
})

describe('Instagram send payloads and windows', () => {
  it('builds direct, public comment and private reply payloads', () => {
    expect(
      buildInstagramSendRequest({
        mode: 'direct',
        instagramAccountId: 'ig-1',
        recipientId: 'c1',
        text: 'Oi',
      }),
    ).toEqual({
      path: '/ig-1/messages',
      body: { recipient: { id: 'c1' }, message: { text: 'Oi' } },
    })
    expect(buildInstagramSendRequest({ mode: 'comment', commentId: 'x1', text: 'Oi' })).toEqual({
      path: '/x1/replies',
      body: { message: 'Oi' },
    })
    expect(
      buildInstagramSendRequest({
        mode: 'private_reply',
        instagramAccountId: 'ig-1',
        commentId: 'x1',
        text: 'Oi',
      }),
    ).toEqual({
      path: '/ig-1/messages',
      body: { recipient: { comment_id: 'x1' }, message: { text: 'Oi' } },
    })
    expect(() =>
      buildInstagramSendRequest({ mode: 'direct', recipientId: 'c1', text: 'Oi' }),
    ).toThrow(/Reconecte/)
  })

  it('enforces 24h direct and 7d private reply, not public comments', () => {
    const now = Date.parse('2026-12-29T12:00:00Z')
    expect(() =>
      assertInstagramWindow({ mode: 'direct', lastInboundAt: '2026-12-28T11:00:00Z', now }),
    ).toThrow(/24 horas/)
    expect(() =>
      assertInstagramWindow({
        mode: 'private_reply',
        lastInboundAt: '2026-12-21T11:00:00Z',
        now,
      }),
    ).toThrow(/7 dias/)
    expect(() =>
      assertInstagramWindow({ mode: 'comment', lastInboundAt: null, now }),
    ).not.toThrow()
  })
})

describe('Instagram migration defaults', () => {
  it('preserves WhatsApp defaults and hides the token from authenticated', () => {
    const sql = readFileSync('supabase/migrations/076_instagram_channel.sql', 'utf8')
    expect(sql).toContain("channel TEXT NOT NULL DEFAULT 'whatsapp'")
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.instagram_config')
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*access_token[^)]*\) ON instagram_config TO authenticated/)
    expect(sql).toContain('idx_conversations_account_channel_external_thread')
    expect(sql).toContain('idx_contacts_account_instagram_user_id')
  })
})


describe('Unified Login token inspection and account selection', () => {
  it('parses debug_token with never-expiring system-user token', () => {
    const inspection = parseTokenInspection({
      data: {
        is_valid: true,
        app_id: '123',
        type: 'SYSTEM_USER',
        expires_at: 0,
        scopes: ['instagram_basic', 'instagram_manage_messages'],
        granular_scopes: [
          { scope: 'instagram_basic', target_ids: ['ig-1'] },
          { scope: 'instagram_manage_messages', target_ids: ['ig-1', 'ig-2'] },
        ],
      },
    })
    expect(inspection).toEqual({
      isValid: true,
      appId: '123',
      type: 'SYSTEM_USER',
      scopes: ['instagram_basic', 'instagram_manage_messages'],
      granularTargetIds: ['ig-1', 'ig-2'],
      expiresAt: null,
    })
    expect(missingInstagramScopes(inspection.scopes)).toEqual([
      'instagram_manage_comments',
    ])
  })

  it('selects exactly one shared account and rejects ambiguity', () => {
    const account = { id: 'ig-1', username: 'hugo', name: null, profilePictureUrl: null }
    expect(selectInstagramAccount([account, account])).toEqual(account)
    expect(() => selectInstagramAccount([])).toThrow(/nenhuma conta/)
    expect(() =>
      selectInstagramAccount([
        account,
        { id: 'ig-2', username: 'outra', name: null, profilePictureUrl: null },
      ]),
    ).toThrow(/@hugo, @outra/)
  })
})
