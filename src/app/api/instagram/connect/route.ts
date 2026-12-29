import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { buildAuthorizeUrl, instagramEnv, signOAuthState } from '@/lib/instagram/core'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const env = instagramEnv()
    if (!env) {
      return NextResponse.json(
        { error: 'Instagram ainda não configurado no servidor.' },
        { status: 503 },
      )
    }
    const state = signOAuthState(
      {
        accountId,
        userId,
        nonce: crypto.randomBytes(24).toString('base64url'),
        expiresAt: Date.now() + 10 * 60 * 1000,
      },
      env.appSecret,
    )
    const response = NextResponse.redirect(buildAuthorizeUrl(env, state))
    response.cookies.set('instagram_oauth_state', state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: new URL(request.url).protocol === 'https:',
      path: '/api/instagram/callback',
      maxAge: 10 * 60,
    })
    return response
  } catch (err) {
    return toErrorResponse(err)
  }
}
