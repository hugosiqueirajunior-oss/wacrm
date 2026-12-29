import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import { instagramGraphPost, InstagramApiError } from '@/lib/instagram/api'
import {
  assertInstagramWindow,
  buildInstagramSendRequest,
  type InstagramReplyMode,
} from '@/lib/instagram/core'

export const dynamic = 'force-dynamic'

/**
 * Supervised send only: an authenticated agent explicitly posts here.
 * Webhook ingestion and GPT drafting never call this route.
 */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const conversationId = typeof body?.conversation_id === 'string' ? body.conversation_id : ''
    const text = typeof body?.content_text === 'string' ? body.content_text.trim() : ''
    const requestedMode = body?.reply_mode
    if (!conversationId || !text) {
      return NextResponse.json({ error: 'Conversa e mensagem são obrigatórias.' }, { status: 400 })
    }

    const db = supabaseAdmin()
    const { data: conversation, error: convErr } = await db
      .from('conversations')
      .select(
        'id, account_id, contact_id, channel, conversation_kind, external_thread_id, instagram_comment_id, instagram_media_id, last_inbound_at',
      )
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (convErr) throw convErr
    if (!conversation || conversation.channel !== 'instagram') {
      return NextResponse.json({ error: 'Conversa do Instagram não encontrada.' }, { status: 404 })
    }

    const mode: InstagramReplyMode =
      conversation.conversation_kind === 'comment'
        ? requestedMode === 'private_reply'
          ? 'private_reply'
          : 'comment'
        : 'direct'
    assertInstagramWindow({ mode, lastInboundAt: conversation.last_inbound_at })

    const [{ data: contact }, { data: config }] = await Promise.all([
      db
        .from('contacts')
        .select('instagram_user_id')
        .eq('id', conversation.contact_id)
        .eq('account_id', accountId)
        .maybeSingle(),
      db
        .from('instagram_config')
        .select('access_token, status, instagram_user_id')
        .eq('account_id', accountId)
        .maybeSingle(),
    ])
    if (!config || config.status !== 'connected') {
      return NextResponse.json({ error: 'Instagram não conectado.' }, { status: 409 })
    }

    const send = buildInstagramSendRequest({
      mode,
      instagramAccountId: config.instagram_user_id,
      recipientId: contact?.instagram_user_id ?? conversation.external_thread_id,
      commentId: conversation.instagram_comment_id,
      text,
    })
    const result = await instagramGraphPost(
      decrypt(config.access_token),
      send.path,
      send.body,
      process.env.INSTAGRAM_APP_SECRET?.trim() || undefined,
    )
    const externalId =
      typeof result.message_id === 'string'
        ? result.message_id
        : typeof result.id === 'string'
          ? result.id
          : null

    const { data: message, error: insertErr } = await db
      .from('messages')
      .insert({
        conversation_id: conversation.id,
        channel: 'instagram',
        sender_type: 'agent',
        sender_id: userId,
        content_type: 'text',
        content_text: text,
        message_id: externalId,
        status: 'sent',
        instagram_media_id: conversation.instagram_media_id,
        instagram_comment_id: conversation.instagram_comment_id,
        channel_metadata: { reply_mode: mode },
      })
      .select('id, message_id, created_at')
      .single()
    if (insertErr) throw insertErr

    await db
      .from('conversations')
      .update({
        last_message_text: text.slice(0, 500),
        last_message_at: message.created_at,
        unread_count: 0,
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversation.id)

    return NextResponse.json({ message, reply_mode: mode })
  } catch (err) {
    if (err instanceof InstagramApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    if (err instanceof Error && /janela|não identificado|vazia/.test(err.message)) {
      return NextResponse.json({ error: err.message }, { status: 422 })
    }
    return toErrorResponse(err)
  }
}
