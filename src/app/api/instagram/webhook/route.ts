import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import {
  instagramEnv,
  parseInstagramWebhook,
  verifyInstagramSignature,
} from '@/lib/instagram/core'
import { ingestInstagramEvent, type InstagramConfigRow } from '@/lib/instagram/ingest'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const env = instagramEnv()
  const url = new URL(request.url)
  const mode = url.searchParams.get('hub.mode')
  const token = url.searchParams.get('hub.verify_token')
  const challenge = url.searchParams.get('hub.challenge')
  if (env && mode === 'subscribe' && token === env.verifyToken && challenge) {
    return new Response(challenge, { status: 200 })
  }
  return new Response('Forbidden', { status: 403 })
}

export async function POST(request: Request) {
  const env = instagramEnv()
  if (!env) return NextResponse.json({ error: 'not configured' }, { status: 503 })
  const rawBody = await request.text()
  if (
    !verifyInstagramSignature(
      rawBody,
      request.headers.get('x-hub-signature-256'),
      env.appSecret,
    )
  ) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 403 })
  }
  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 })
  }
  const events = parseInstagramWebhook(payload)
  const db = supabaseAdmin()
  const byAccount = new Map<string, InstagramConfigRow | null>()
  let inserted = 0
  for (const event of events) {
    if (!byAccount.has(event.instagramAccountId)) {
      const { data } = await db
        .from('instagram_config')
        .select('id, account_id, user_id, instagram_user_id, username, access_token, status')
        .eq('instagram_user_id', event.instagramAccountId)
        .eq('status', 'connected')
        .maybeSingle()
      byAccount.set(event.instagramAccountId, (data as InstagramConfigRow | null) ?? null)
    }
    const config = byAccount.get(event.instagramAccountId)
    if (!config) continue
    const result = await ingestInstagramEvent(db, config, event)
    if (result.inserted) inserted += 1
  }
  return NextResponse.json({ received: events.length, inserted })
}
