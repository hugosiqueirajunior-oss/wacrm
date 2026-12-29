import crypto from 'node:crypto'
import {
  INSTAGRAM_GRAPH_VERSION,
  INSTAGRAM_WEBHOOK_FIELDS,
  missingInstagramScopes,
  parseTokenInspection,
  selectInstagramAccount,
  type InstagramAccountSummary,
  type InstagramEnv,
  type InstagramTokenInspection,
} from './core'

// Instagram API with Unified Login: Business Integration System User token
// on graph.facebook.com. graph.instagram.com / instagram_business_* belong
// to the older Instagram Login setup and do not work here.
const GRAPH = `https://graph.facebook.com/${INSTAGRAM_GRAPH_VERSION}`

export class InstagramApiError extends Error {
  status: number
  constructor(message: string, status = 502) {
    super(message)
    this.status = status
  }
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const error = data.error as Record<string, unknown> | undefined
    throw new InstagramApiError(
      typeof error?.message === 'string' ? error.message : `Instagram API HTTP ${res.status}`,
      res.status >= 400 && res.status < 500 ? 400 : 502,
    )
  }
  return data
}

function appSecretProof(accessToken: string, appSecret?: string): string | null {
  if (!appSecret) return null
  return crypto.createHmac('sha256', appSecret).update(accessToken).digest('hex')
}

async function graphGet(
  accessToken: string,
  path: string,
  params: Record<string, string> = {},
  appSecret?: string,
): Promise<Record<string, unknown>> {
  const url = new URL(`${GRAPH}${path}`)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  const proof = appSecretProof(accessToken, appSecret)
  if (proof) url.searchParams.set('appsecret_proof', proof)
  return readJson(
    await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    }),
  )
}

function asAccount(raw: unknown): InstagramAccountSummary | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  if (typeof row.id !== 'string' && typeof row.id !== 'number') return null
  return {
    id: String(row.id),
    username: typeof row.username === 'string' ? row.username : null,
    name: typeof row.name === 'string' ? row.name : null,
    profilePictureUrl:
      typeof row.profile_picture_url === 'string' ? row.profile_picture_url : null,
  }
}

/** Exchange the Unified Login code for a system-user access token. */
export async function exchangeCode(env: InstagramEnv, code: string) {
  const url = new URL(`${GRAPH}/oauth/access_token`)
  url.searchParams.set('client_id', env.appId)
  url.searchParams.set('client_secret', env.appSecret)
  url.searchParams.set('redirect_uri', env.redirectUri)
  url.searchParams.set('code', code)
  const data = await readJson(await fetch(url, { cache: 'no-store' }))
  if (typeof data.access_token !== 'string') {
    throw new InstagramApiError('A Meta não devolveu o token do Instagram.')
  }
  return { accessToken: data.access_token }
}

/**
 * Validate the token belongs to this app, is a system-user token, and was
 * actually granted the three permissions the configuration requests.
 * Configured permissions are not proof of consent, so check the grant.
 */
export async function inspectToken(
  env: InstagramEnv,
  accessToken: string,
): Promise<InstagramTokenInspection> {
  const url = new URL(`${GRAPH}/debug_token`)
  url.searchParams.set('input_token', accessToken)
  // App access token, server-side only.
  url.searchParams.set('access_token', `${env.appId}|${env.appSecret}`)
  const inspection = parseTokenInspection(await readJson(await fetch(url, { cache: 'no-store' })))
  if (!inspection.isValid) {
    throw new InstagramApiError('A Meta devolveu um token do Instagram inválido.')
  }
  if (inspection.appId && inspection.appId !== env.appId) {
    throw new InstagramApiError('O token do Instagram pertence a outro app da Meta.')
  }
  if (inspection.type && inspection.type !== 'SYSTEM_USER') {
    throw new InstagramApiError(
      `Token do Instagram inesperado (${inspection.type}). Confira se a configuração usa token de usuário do sistema.`,
    )
  }
  const missing = missingInstagramScopes(inspection.scopes)
  if (missing.length) {
    throw new InstagramApiError(
      `Faltam permissões do Instagram: ${missing.join(', ')}. Confira a configuração na Meta e reconecte.`,
    )
  }
  return inspection
}

/**
 * Discover the shared Instagram professional account.
 * Primary: GET /me/assigned_instagram_accounts (documented for Unified
 * Login). Known gap: when the account lives in the same portfolio that
 * owns the app, that edge can return empty even though the token works;
 * then fall back to asset IDs named in debug_token granular_scopes and
 * probe each as an Instagram account.
 */
export async function discoverInstagramAccount(
  env: InstagramEnv,
  accessToken: string,
  inspection: InstagramTokenInspection,
): Promise<InstagramAccountSummary & { clientBusinessId: string | null }> {
  const me = await graphGet(
    accessToken,
    '/me',
    { fields: 'id,client_business_id' },
    env.appSecret,
  )
  const clientBusinessId =
    typeof me.client_business_id === 'string' || typeof me.client_business_id === 'number'
      ? String(me.client_business_id)
      : null

  const accounts: InstagramAccountSummary[] = []
  let after: string | undefined
  for (let page = 0; page < 20; page++) {
    const data = await graphGet(
      accessToken,
      '/me/assigned_instagram_accounts',
      {
        fields: 'id,username,name,profile_picture_url',
        limit: '50',
        ...(after ? { after } : {}),
      },
      env.appSecret,
    )
    if (Array.isArray(data.data)) {
      for (const raw of data.data) {
        const account = asAccount(raw)
        if (account) accounts.push(account)
      }
    }
    const paging = data.paging as Record<string, unknown> | undefined
    const cursors = paging?.cursors as Record<string, unknown> | undefined
    after = typeof cursors?.after === 'string' ? cursors.after : undefined
    if (!after || !paging?.next) break
  }

  if (accounts.length === 0) {
    for (const candidateId of inspection.granularTargetIds) {
      try {
        const profile = await fetchInstagramProfile(env, accessToken, candidateId)
        if (profile.username) accounts.push(profile)
      } catch {
        // Not an Instagram account asset (could be another asset type).
      }
    }
  }

  return { ...selectInstagramAccount(accounts), clientBusinessId }
}

export async function fetchInstagramProfile(
  env: InstagramEnv,
  accessToken: string,
  instagramAccountId: string,
): Promise<InstagramAccountSummary> {
  const data = await graphGet(
    accessToken,
    `/${encodeURIComponent(instagramAccountId)}`,
    { fields: 'id,username,name,profile_picture_url' },
    env.appSecret,
  )
  const account = asAccount(data)
  if (!account) throw new InstagramApiError('A Meta não devolveu a conta do Instagram.')
  return account
}

export async function subscribeInstagramWebhooks(
  env: InstagramEnv,
  accessToken: string,
  instagramAccountId: string,
) {
  const url = new URL(
    `${GRAPH}/${encodeURIComponent(instagramAccountId)}/subscribed_apps`,
  )
  url.searchParams.set('subscribed_fields', INSTAGRAM_WEBHOOK_FIELDS.join(','))
  const proof = appSecretProof(accessToken, env.appSecret)
  if (proof) url.searchParams.set('appsecret_proof', proof)
  await readJson(
    await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    }),
  )
}

export async function instagramGraphPost(
  accessToken: string,
  path: string,
  body: Record<string, unknown>,
  appSecret?: string,
) {
  const url = new URL(`${GRAPH}${path}`)
  const proof = appSecretProof(accessToken, appSecret)
  if (proof) url.searchParams.set('appsecret_proof', proof)
  return readJson(
    await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    }),
  )
}

/** Profile of a person who messaged the account (IGSID), for inbox names. */
export async function fetchInstagramUserProfile(
  env: InstagramEnv,
  accessToken: string,
  igsid: string,
): Promise<{ name: string | null; username: string | null; profilePictureUrl: string | null }> {
  const data = await graphGet(
    accessToken,
    `/${encodeURIComponent(igsid)}`,
    { fields: 'name,username,profile_pic' },
    env.appSecret,
  )
  return {
    name: typeof data.name === 'string' ? data.name : null,
    username: typeof data.username === 'string' ? data.username : null,
    profilePictureUrl: typeof data.profile_pic === 'string' ? data.profile_pic : null,
  }
}
