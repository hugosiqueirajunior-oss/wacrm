import type { SupabaseClient } from '@supabase/supabase-js'
import type { InstagramEvent } from './core'

export interface InstagramConfigRow {
  id: string
  account_id: string
  user_id: string
  instagram_user_id: string
  username: string | null
  access_token: string
  status: string
}

async function ensureContact(
  db: SupabaseClient,
  config: InstagramConfigRow,
  instagramUserId: string,
  username: string | null,
) {
  const { data: existing, error: findErr } = await db
    .from('contacts')
    .select('id')
    .eq('account_id', config.account_id)
    .eq('instagram_user_id', instagramUserId)
    .maybeSingle()
  if (findErr) throw findErr
  if (existing) {
    if (username) {
      await db
        .from('contacts')
        .update({ instagram_username: username, name: username })
        .eq('id', existing.id)
    }
    return existing.id as string
  }
  const { data, error } = await db
    .from('contacts')
    .insert({
      user_id: config.user_id,
      account_id: config.account_id,
      channel: 'instagram',
      phone: '',
      name: username,
      instagram_user_id: instagramUserId,
      instagram_username: username,
    })
    .select('id')
    .single()
  if (error) {
    // Concurrent webhook delivery may have won the unique index race.
    const { data: raced } = await db
      .from('contacts')
      .select('id')
      .eq('account_id', config.account_id)
      .eq('instagram_user_id', instagramUserId)
      .maybeSingle()
    if (raced) return raced.id as string
    throw error
  }
  return data.id as string
}

async function ensureConversation(
  db: SupabaseClient,
  config: InstagramConfigRow,
  contactId: string,
  event: InstagramEvent,
) {
  const externalThreadId = event.kind === 'message' ? event.senderId : event.commentId
  const { data: existing, error: findErr } = await db
    .from('conversations')
    .select('id, unread_count, status')
    .eq('account_id', config.account_id)
    .eq('channel', 'instagram')
    .eq('external_thread_id', externalThreadId)
    .maybeSingle()
  if (findErr) throw findErr
  if (existing) return existing

  const { data, error } = await db
    .from('conversations')
    .insert({
      user_id: config.user_id,
      account_id: config.account_id,
      contact_id: contactId,
      channel: 'instagram',
      conversation_kind: event.kind === 'comment' ? 'comment' : 'direct',
      external_thread_id: externalThreadId,
      instagram_media_id: event.kind === 'comment' ? event.mediaId : null,
      instagram_comment_id: event.kind === 'comment' ? event.commentId : null,
      instagram_parent_comment_id: event.kind === 'comment' ? event.parentCommentId : null,
      instagram_is_message_request:
        event.kind === 'message' ? event.isMessageRequest : null,
      status: 'open',
      unread_count: 0,
      // Instagram is supervised-only in this integration. Even if WhatsApp
      // auto-reply is enabled for the account, never auto-answer here.
      ai_autoreply_disabled: true,
    })
    .select('id, unread_count, status')
    .single()
  if (error) {
    const { data: raced } = await db
      .from('conversations')
      .select('id, unread_count, status')
      .eq('account_id', config.account_id)
      .eq('channel', 'instagram')
      .eq('external_thread_id', externalThreadId)
      .maybeSingle()
    if (raced) return raced
    throw error
  }
  return data
}

export async function ingestInstagramEvent(
  db: SupabaseClient,
  config: InstagramConfigRow,
  event: InstagramEvent,
): Promise<{ inserted: boolean; conversationId: string }> {
  const isOwnComment = event.kind === 'comment' && event.senderId === config.instagram_user_id
  const customerId =
    event.kind === 'message' && event.isEcho ? event.recipientId : event.senderId
  const username = event.kind === 'comment' ? event.username : null
  const contactId = await ensureContact(db, config, customerId, username)
  const conversation = await ensureConversation(db, config, contactId, event)
  const externalMessageId = event.kind === 'message' ? event.messageId : event.commentId
  const senderType = event.kind === 'message' && event.isEcho ? 'agent' : 'customer'

  const { data: inserted, error } = await db
    .from('messages')
    .upsert(
      {
        conversation_id: conversation.id,
        channel: 'instagram',
        sender_type: senderType,
        content_type: 'text',
        content_text: event.text,
        message_id: externalMessageId,
        status: senderType === 'customer' ? 'delivered' : 'sent',
        created_at: event.timestamp,
        instagram_media_id: event.kind === 'comment' ? event.mediaId : null,
        instagram_comment_id: event.kind === 'comment' ? event.commentId : null,
        instagram_parent_comment_id:
          event.kind === 'comment' ? event.parentCommentId : null,
        channel_metadata:
          event.kind === 'message'
            ? { attachments: event.attachments, is_message_request: event.isMessageRequest }
            : { username: event.username },
      },
      { onConflict: 'conversation_id,message_id', ignoreDuplicates: true },
    )
    .select('id')
  if (error) throw error
  const wasInserted = (inserted?.length ?? 0) > 0
  if (!wasInserted) return { inserted: false, conversationId: conversation.id }

  await db
    .from('conversations')
    .update({
      status: 'open',
      last_message_text: event.text.slice(0, 500),
      last_message_at: event.timestamp,
      unread_count:
        senderType === 'customer' && !isOwnComment
          ? (conversation.unread_count ?? 0) + 1
          : conversation.unread_count ?? 0,
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversation.id)

  return { inserted: true, conversationId: conversation.id }
}
