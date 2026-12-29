import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { instagramEnv } from '@/lib/instagram/core'

export const dynamic = 'force-dynamic'

const SAFE_COLUMNS =
  'id, account_id, instagram_user_id, username, name, profile_picture_url, token_expires_at, scopes, status, subscribed_at, last_error, connected_at, updated_at'

export async function GET() {
  try {
    const { accountId } = await requireRole('viewer')
    const { data, error } = await supabaseAdmin()
      .from('instagram_config')
      .select(SAFE_COLUMNS)
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) throw error
    return NextResponse.json({ configured: Boolean(instagramEnv()), config: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST() {
  // Unified Login system-user tokens have no refresh flow (configured to
  // never expire). Older Instagram Login rows cannot be refreshed here
  // either; reconnecting replaces the token. Kept as an explicit response
  // instead of a silent no-op so stale clients get a clear instruction.
  try {
    const { accountId } = await requireRole('admin')
    const { data, error } = await supabaseAdmin()
      .from('instagram_config')
      .select('id, token_expires_at, scopes')
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) throw error
    if (!data) return NextResponse.json({ error: 'Instagram não conectado.' }, { status: 404 })
    return NextResponse.json(
      {
        refreshed: false,
        token_expires_at: data.token_expires_at,
        error:
          'O token do Instagram não precisa de renovação. Se algo falhar, reconecte a conta.',
      },
      { status: 409 },
    )
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE() {
  try {
    const { accountId } = await requireRole('admin')
    const { error } = await supabaseAdmin()
      .from('instagram_config')
      .delete()
      .eq('account_id', accountId)
    if (error) throw error
    return NextResponse.json({ disconnected: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
