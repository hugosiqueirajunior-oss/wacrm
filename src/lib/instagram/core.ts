import crypto from 'node:crypto'

// Unified Login permissions live in the Facebook Login for Business
// configuration (config_id), not in a scope parameter on the dialog URL.
export const INSTAGRAM_SCOPES = [
  'instagram_basic',
  'instagram_manage_messages',
  'instagram_manage_comments',
] as const

export const INSTAGRAM_GRAPH_VERSION = 'v27.0'
export const INSTAGRAM_WEBHOOK_FIELDS = [
  'messages',
  'messaging_postbacks',
  'messaging_seen',
  'message_reactions',
  'comments',
  'live_comments',
] as const

export interface InstagramEnv {
  appId: string
  appSecret: string
  configId: string
  redirectUri: string
  verifyToken: string
}

export function instagramEnv(): InstagramEnv | null {
  const appId = process.env.INSTAGRAM_APP_ID?.trim()
  const appSecret = process.env.INSTAGRAM_APP_SECRET?.trim()
  const configId = process.env.INSTAGRAM_CONFIG_ID?.trim()
  const redirectUri = process.env.INSTAGRAM_REDIRECT_URI?.trim()
  const verifyToken = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN?.trim()
  if (!appId || !appSecret || !configId || !redirectUri || !verifyToken) return null
  return { appId, appSecret, configId, redirectUri, verifyToken }
}

export function buildAuthorizeUrl(env: InstagramEnv, state: string): string {
  const url = new URL('https://www.facebook.com/dialog/oauth')
  url.searchParams.set('client_id', env.appId)
  url.searchParams.set('config_id', env.configId)
  url.searchParams.set('redirect_uri', env.redirectUri)
  url.searchParams.set('response_type', 'code')
  // Shows both Instagram and Facebook choices in the Unified Login dialog.
  url.searchParams.set('prompt', 'login')
  url.searchParams.set('state', state)
  return url.toString()
}

export interface OAuthState {
  accountId: string
  userId: string
  nonce: string
  expiresAt: number
}

function b64url(input: string): string {
  return Buffer.from(input).toString('base64url')
}

export function signOAuthState(state: OAuthState, secret: string): string {
  const payload = b64url(JSON.stringify(state))
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

export function verifyOAuthState(
  token: string | null | undefined,
  secret: string,
  now = Date.now(),
): OAuthState | null {
  if (!token) return null
  const [payload, sig, extra] = token.split('.')
  if (!payload || !sig || extra) return null
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const state = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as OAuthState
    if (!state.accountId || !state.userId || !state.nonce || state.expiresAt <= now) return null
    return state
  } catch {
    return null
  }
}

export function verifyInstagramSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string,
): boolean {
  if (!signatureHeader?.startsWith('sha256=')) return false
  const expected =
    'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')
  const a = Buffer.from(signatureHeader)
  const b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

export type InstagramEvent =
  | {
      kind: 'message'
      instagramAccountId: string
      senderId: string
      recipientId: string
      messageId: string
      text: string
      timestamp: string
      isEcho: boolean
      isMessageRequest: boolean | null
      attachments: unknown[]
    }
  | {
      kind: 'comment'
      instagramAccountId: string
      commentId: string
      mediaId: string | null
      parentCommentId: string | null
      senderId: string
      username: string | null
      text: string
      timestamp: string
    }

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}
function asString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : typeof value === 'number' ? String(value) : null
}
function isoTimestamp(value: unknown): string {
  const n = typeof value === 'number' ? value : Number(value)
  if (Number.isFinite(n) && n > 0) {
    return new Date(n < 10_000_000_000 ? n * 1000 : n).toISOString()
  }
  return new Date().toISOString()
}

export function parseInstagramWebhook(payload: unknown): InstagramEvent[] {
  const root = asRecord(payload)
  if (!root || root.object !== 'instagram' || !Array.isArray(root.entry)) return []
  const events: InstagramEvent[] = []
  for (const rawEntry of root.entry) {
    const entry = asRecord(rawEntry)
    const instagramAccountId = asString(entry?.id)
    if (!entry || !instagramAccountId) continue

    if (Array.isArray(entry.messaging)) {
      for (const raw of entry.messaging) {
        const item = asRecord(raw)
        const sender = asRecord(item?.sender)
        const recipient = asRecord(item?.recipient)
        const message = asRecord(item?.message)
        const senderId = asString(sender?.id)
        const recipientId = asString(recipient?.id)
        const messageId = asString(message?.mid)
        if (!item || !senderId || !recipientId || !messageId || !message) continue
        const attachments = Array.isArray(message.attachments) ? message.attachments : []
        const text = asString(message.text) ?? (attachments.length ? '[Mídia do Instagram]' : '')
        if (!text) continue
        events.push({
          kind: 'message',
          instagramAccountId,
          senderId,
          recipientId,
          messageId,
          text,
          timestamp: isoTimestamp(item.timestamp),
          isEcho: message.is_echo === true,
          // Meta's messaging webhook does not reliably label Primary vs
          // Requests. Preserve an explicit flag only if a future payload
          // supplies one; otherwise null = unknown, never guessed.
          isMessageRequest:
            typeof item.is_message_request === 'boolean' ? item.is_message_request : null,
          attachments,
        })
      }
    }

    if (Array.isArray(entry.changes)) {
      for (const raw of entry.changes) {
        const change = asRecord(raw)
        if (change?.field !== 'comments' && change?.field !== 'live_comments') continue
        const value = asRecord(change.value)
        const from = asRecord(value?.from)
        const media = asRecord(value?.media)
        const commentId = asString(value?.id)
        const senderId = asString(from?.id)
        const text = asString(value?.text)
        if (!value || !commentId || !senderId || !text) continue
        events.push({
          kind: 'comment',
          instagramAccountId,
          commentId,
          mediaId: asString(media?.id),
          parentCommentId: asString(value.parent_id),
          senderId,
          username: asString(from?.username),
          text,
          timestamp: isoTimestamp(value.timestamp ?? entry.time),
        })
      }
    }
  }
  return events
}

export type InstagramReplyMode = 'direct' | 'comment' | 'private_reply'

export function assertInstagramWindow(input: {
  mode: InstagramReplyMode
  lastInboundAt: string | null | undefined
  now?: number
}): void {
  if (input.mode === 'comment') return
  const limitMs = input.mode === 'private_reply' ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
  const last = input.lastInboundAt ? new Date(input.lastInboundAt).getTime() : NaN
  if (!Number.isFinite(last) || (input.now ?? Date.now()) - last > limitMs) {
    throw new Error(
      input.mode === 'private_reply'
        ? 'A janela de 7 dias para responder este comentário no direct já fechou.'
        : 'A janela de 24 horas do Instagram já fechou. Aguarde o cliente escrever de novo.',
    )
  }
}

export function buildInstagramSendRequest(input: {
  mode: InstagramReplyMode
  instagramAccountId?: string | null
  recipientId?: string | null
  commentId?: string | null
  text: string
}): { path: string; body: Record<string, unknown> } {
  const text = input.text.trim()
  if (!text) throw new Error('Mensagem vazia.')
  if (input.mode === 'comment') {
    if (!input.commentId) throw new Error('Comentário do Instagram não identificado.')
    return {
      path: `/${encodeURIComponent(input.commentId)}/replies`,
      body: { message: text },
    }
  }
  // Unified Login: /me is the system user, so messaging must name the
  // Instagram professional account ID in the path.
  if (!input.instagramAccountId) {
    throw new Error('Conta do Instagram não identificada. Reconecte o Instagram.')
  }
  const messagesPath = `/${encodeURIComponent(input.instagramAccountId)}/messages`
  if (input.mode === 'private_reply') {
    if (!input.commentId) throw new Error('Comentário do Instagram não identificado.')
    return {
      path: messagesPath,
      body: { recipient: { comment_id: input.commentId }, message: { text } },
    }
  }
  if (!input.recipientId) throw new Error('Cliente do Instagram não identificado.')
  return {
    path: messagesPath,
    body: { recipient: { id: input.recipientId }, message: { text } },
  }
}


export interface InstagramAccountSummary {
  id: string
  username: string | null
  name: string | null
  profilePictureUrl: string | null
}

export interface InstagramTokenInspection {
  isValid: boolean
  appId: string | null
  type: string | null
  scopes: string[]
  /** Asset IDs named by granular_scopes (fallback account discovery). */
  granularTargetIds: string[]
  /** ISO expiry, or null when Meta reports 0/absent (never expires). */
  expiresAt: string | null
}

export function parseTokenInspection(payload: unknown): InstagramTokenInspection {
  const root = asRecord(payload)
  const data = asRecord(root?.data) ?? root
  const scopes = Array.isArray(data?.scopes) ? data.scopes.map(String) : []
  const granularTargetIds: string[] = []
  if (Array.isArray(data?.granular_scopes)) {
    for (const raw of data.granular_scopes) {
      const entry = asRecord(raw)
      if (Array.isArray(entry?.target_ids)) {
        for (const id of entry.target_ids) {
          const value = asString(id)
          if (value && !granularTargetIds.includes(value)) granularTargetIds.push(value)
        }
      }
    }
  }
  const expires = typeof data?.expires_at === 'number' ? data.expires_at : 0
  return {
    isValid: data?.is_valid === true,
    appId: asString(data?.app_id),
    type: asString(data?.type),
    scopes,
    granularTargetIds,
    expiresAt: expires > 0 ? new Date(expires * 1000).toISOString() : null,
  }
}

export function missingInstagramScopes(scopes: string[]): string[] {
  return INSTAGRAM_SCOPES.filter((scope) => !scopes.includes(scope))
}

export function selectInstagramAccount(
  accounts: InstagramAccountSummary[],
): InstagramAccountSummary {
  const unique = [...new Map(accounts.map((a) => [a.id, a])).values()]
  if (unique.length === 0) {
    throw new Error(
      'A Meta não devolveu nenhuma conta do Instagram compartilhada. Confira se a conta profissional foi selecionada no login e se o convite de testador foi aceito.',
    )
  }
  if (unique.length > 1) {
    const names = unique.map((a) => (a.username ? `@${a.username}` : a.id)).join(', ')
    throw new Error(
      `Mais de uma conta do Instagram foi compartilhada (${names}). Reconecte compartilhando somente a conta deste CRM.`,
    )
  }
  return unique[0]
}
