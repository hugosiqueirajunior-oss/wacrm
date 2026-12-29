import { afterEach, describe, expect, it, vi } from 'vitest'
import { discoverInstagramAccount, exchangeCode, inspectToken } from './api'
import type { InstagramEnv } from './core'

const env: InstagramEnv = {
  appId: '123',
  appSecret: 'secret',
  configId: 'config-1',
  redirectUri: 'https://wacrm-b5ho.netlify.app/api/instagram/callback',
  verifyToken: 'verify',
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Unified Login API', () => {
  it('exchanges code on graph.facebook.com with Meta app credentials', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      void input
      return jsonResponse({ access_token: 'token-1' })
    })
    vi.stubGlobal('fetch', fetchMock)
    await expect(exchangeCode(env, 'code-1')).resolves.toEqual({ accessToken: 'token-1' })
    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe(
      'https://graph.facebook.com/v27.0/oauth/access_token',
    )
    expect(url.searchParams.get('client_id')).toBe('123')
    expect(url.searchParams.get('redirect_uri')).toBe(env.redirectUri)
    expect(url.searchParams.get('code')).toBe('code-1')
  })

  it('rejects tokens missing a required permission', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          data: {
            is_valid: true,
            app_id: '123',
            type: 'SYSTEM_USER',
            expires_at: 0,
            scopes: ['instagram_basic', 'instagram_manage_messages'],
          },
        }),
      ),
    )
    await expect(inspectToken(env, 'token-1')).rejects.toThrow(
      /instagram_manage_comments/,
    )
  })

  it('discovers account via assigned_instagram_accounts', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/me')) {
        return jsonResponse({ id: 'sys-1', client_business_id: 'biz-1' })
      }
      return jsonResponse({
        data: [{ id: 'ig-1', username: 'hugoalmeida_j', name: 'Hugo Almeida' }],
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const account = await discoverInstagramAccount(env, 'token-1', {
      isValid: true,
      appId: '123',
      type: 'SYSTEM_USER',
      scopes: [],
      granularTargetIds: [],
      expiresAt: null,
    })
    expect(account).toMatchObject({
      id: 'ig-1',
      username: 'hugoalmeida_j',
      clientBusinessId: 'biz-1',
    })
  })

  it('falls back to granular_scopes targets when assigned list is empty', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/me/assigned_instagram_accounts')) {
        return jsonResponse({ data: [] })
      }
      if (url.pathname.endsWith('/me')) return jsonResponse({ id: 'sys-1' })
      if (url.pathname.endsWith('/ig-1')) {
        return jsonResponse({ id: 'ig-1', username: 'hugoalmeida_j' })
      }
      return jsonResponse({ error: { message: 'not an instagram account' } }, 400)
    })
    vi.stubGlobal('fetch', fetchMock)
    const account = await discoverInstagramAccount(env, 'token-1', {
      isValid: true,
      appId: '123',
      type: 'SYSTEM_USER',
      scopes: [],
      granularTargetIds: ['other-asset', 'ig-1'],
      expiresAt: null,
    })
    expect(account.username).toBe('hugoalmeida_j')
  })
})
