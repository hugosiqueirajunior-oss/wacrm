import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { encrypt } from '@/lib/whatsapp/encryption'
import {
  discoverInstagramAccount,
  exchangeCode,
  inspectToken,
  subscribeInstagramWebhooks,
} from '@/lib/instagram/api'
import { instagramEnv, verifyOAuthState } from '@/lib/instagram/core'

export const dynamic = 'force-dynamic'

function settingsRedirect(request: Request, params: Record<string, string>) {
  const url = new URL('/settings', request.url)
  url.searchParams.set('tab', 'instagram')
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  const response = NextResponse.redirect(url)
  response.cookies.delete('instagram_oauth_state')
  return response
}

export async function GET(request: Request) {
  const env = instagramEnv()
  if (!env) return settingsRedirect(request, { instagram_error: 'not_configured' })
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const stateToken = url.searchParams.get('state')
  const cookieState = (await cookies()).get('instagram_oauth_state')?.value
  const state = verifyOAuthState(stateToken, env.appSecret)
  if (!code || !state || cookieState !== stateToken) {
    return settingsRedirect(request, { instagram_error: 'invalid_state' })
  }

  try {
    // Unified Login: one exchange returns a Business Integration System
    // User token (never expires when the configuration says so).
    const { accessToken } = await exchangeCode(env, code)
    const inspection = await inspectToken(env, accessToken)
    const profile = await discoverInstagramAccount(env, accessToken, inspection)
    let subscribedAt: string | null = null
    let lastError: string | null = null
    try {
      await subscribeInstagramWebhooks(env, accessToken, profile.id)
      subscribedAt = new Date().toISOString()
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Falha ao assinar webhooks.'
    }
    const db = supabaseAdmin()
    const { error } = await db.from('instagram_config').upsert(
      {
        account_id: state.accountId,
        user_id: state.userId,
        instagram_user_id: profile.id,
        username: profile.username,
        name: profile.name,
        profile_picture_url: profile.profilePictureUrl,
        access_token: encrypt(accessToken),
        token_expires_at: inspection.expiresAt,
        scopes: inspection.scopes,
        status: 'connected',
        subscribed_at: subscribedAt,
        last_error: lastError,
        connected_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'account_id' },
    )
    if (error) throw error
    return settingsRedirect(request, {
      instagram_connected: '1',
      ...(lastError ? { instagram_warning: 'webhook_subscription' } : {}),
    })
  } catch (err) {
    console.error('[instagram/callback]', err)
    return settingsRedirect(request, { instagram_error: 'connect_failed' })
  }
}
