-- Instagram channel (Instagram API with Unified Login).
-- Additive/idempotent: existing WhatsApp rows default to channel='whatsapp'.

ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp'
    CHECK (channel IN ('whatsapp', 'instagram')),
  ADD COLUMN IF NOT EXISTS instagram_user_id TEXT,
  ADD COLUMN IF NOT EXISTS instagram_username TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_account_instagram_user_id
  ON public.contacts (account_id, instagram_user_id)
  WHERE instagram_user_id IS NOT NULL;

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp'
    CHECK (channel IN ('whatsapp', 'instagram')),
  ADD COLUMN IF NOT EXISTS conversation_kind TEXT NOT NULL DEFAULT 'direct'
    CHECK (conversation_kind IN ('direct', 'comment')),
  ADD COLUMN IF NOT EXISTS external_thread_id TEXT,
  ADD COLUMN IF NOT EXISTS instagram_media_id TEXT,
  ADD COLUMN IF NOT EXISTS instagram_comment_id TEXT,
  ADD COLUMN IF NOT EXISTS instagram_parent_comment_id TEXT,
  ADD COLUMN IF NOT EXISTS instagram_is_message_request BOOLEAN;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_account_channel_external_thread
  ON public.conversations (account_id, channel, external_thread_id)
  WHERE external_thread_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_account_instagram_comment
  ON public.conversations (account_id, instagram_comment_id)
  WHERE instagram_comment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_account_channel_last_message
  ON public.conversations (account_id, channel, last_message_at DESC);

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp'
    CHECK (channel IN ('whatsapp', 'instagram')),
  ADD COLUMN IF NOT EXISTS instagram_media_id TEXT,
  ADD COLUMN IF NOT EXISTS instagram_comment_id TEXT,
  ADD COLUMN IF NOT EXISTS instagram_parent_comment_id TEXT,
  ADD COLUMN IF NOT EXISTS channel_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- messages.message_id already has UNIQUE(conversation_id, message_id)
-- (migration 037), which is the webhook idempotency key for Instagram too.

CREATE TABLE IF NOT EXISTS public.instagram_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  instagram_user_id TEXT NOT NULL,
  username TEXT,
  name TEXT,
  profile_picture_url TEXT,
  access_token TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ,
  scopes TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'disconnected', 'error')),
  subscribed_at TIMESTAMPTZ,
  last_error TEXT,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (account_id),
  UNIQUE (instagram_user_id)
);

ALTER TABLE public.instagram_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS instagram_config_select ON public.instagram_config;
DROP POLICY IF EXISTS instagram_config_insert ON public.instagram_config;
DROP POLICY IF EXISTS instagram_config_update ON public.instagram_config;
DROP POLICY IF EXISTS instagram_config_delete ON public.instagram_config;
CREATE POLICY instagram_config_select ON public.instagram_config
  FOR SELECT USING (is_account_member(account_id));
CREATE POLICY instagram_config_insert ON public.instagram_config
  FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY instagram_config_update ON public.instagram_config
  FOR UPDATE USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY instagram_config_delete ON public.instagram_config
  FOR DELETE USING (is_account_member(account_id, 'admin'));

-- Token is server-only, mirroring migration 074 for whatsapp_config/ai_configs.
REVOKE ALL ON TABLE public.instagram_config FROM anon, authenticated;
GRANT SELECT (
  id, account_id, user_id, instagram_user_id, username, name,
  profile_picture_url, token_expires_at, scopes, status, subscribed_at,
  last_error, connected_at, created_at, updated_at
) ON TABLE public.instagram_config TO authenticated;
GRANT ALL ON TABLE public.instagram_config TO service_role;

COMMENT ON COLUMN public.conversations.instagram_is_message_request IS
  'NULL when Meta webhook/API does not expose whether an Instagram DM began as a message request.';
COMMENT ON COLUMN public.instagram_config.access_token IS
  'AES-256-GCM encrypted Business Integration System User token (Unified Login; token_expires_at NULL = never expires). Server-only; never grant SELECT to authenticated.';

-- A connected Instagram account is account data: redeem_invitation must
-- refuse to delete an old account that has one (mirrors whatsapp_config).
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM atelie_orders WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM atelie_events WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM atelie_tasks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM atelie_pieces WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM atelie_stock WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM atelie_supplies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM atelie_cash WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM instagram_config WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;
ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
