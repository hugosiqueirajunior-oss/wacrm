-- Ateliê: encomendas, agenda, tarefas, custos, estoque, fornecedores e caixa.
-- Leitura para qualquer membro da conta; escrita para agente ou acima.

CREATE TABLE IF NOT EXISTS public.atelie_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID,
  customer TEXT NOT NULL CHECK (btrim(customer) <> ''),
  item TEXT NOT NULL CHECK (btrim(item) <> ''),
  price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  paid NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (paid >= 0),
  stage TEXT NOT NULL DEFAULT 'A fazer'
    CHECK (stage IN ('A fazer','Pintura','Forno','Pronto','Enviado')),
  stage_since TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_date DATE,
  tracking_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (contact_id, account_id)
    REFERENCES public.contacts(id, account_id) ON DELETE SET NULL (contact_id)
);

CREATE TABLE IF NOT EXISTS public.atelie_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (btrim(title) <> ''),
  event_date DATE NOT NULL,
  event_time TIME,
  confirmed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.atelie_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (btrim(title) <> ''),
  due_date DATE,
  done BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.atelie_pieces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (btrim(name) <> ''),
  porcelain NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (porcelain >= 0),
  decal_sheet NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (decal_sheet >= 0),
  pieces_per_sheet NUMERIC(8,2) NOT NULL DEFAULT 1 CHECK (pieces_per_sheet > 0),
  gold NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (gold >= 0),
  paint NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (paint >= 0),
  hours NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (hours >= 0),
  hour_rate NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (hour_rate >= 0),
  firings NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (firings >= 0),
  firing_cost NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (firing_cost >= 0),
  packaging NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (packaging >= 0),
  loss_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (loss_pct BETWEEN 0 AND 100),
  margin_pct NUMERIC(5,2) NOT NULL DEFAULT 30 CHECK (margin_pct >= 0),
  fee_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (fee_pct >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (margin_pct + fee_pct <= 90)
);

CREATE TABLE IF NOT EXISTS public.atelie_stock (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (btrim(name) <> ''),
  quantity NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  minimum NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (minimum >= 0),
  supplier TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.atelie_supplies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  supplier TEXT NOT NULL CHECK (btrim(supplier) <> ''),
  item TEXT NOT NULL CHECK (btrim(item) <> ''),
  amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  due_date DATE,
  received BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.atelie_cash (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  description TEXT NOT NULL CHECK (btrim(description) <> ''),
  category TEXT NOT NULL DEFAULT 'Outros',
  amount NUMERIC(12,2) NOT NULL CHECK (amount <> 0),
  happened_on DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['atelie_orders','atelie_events','atelie_tasks','atelie_pieces','atelie_stock','atelie_supplies','atelie_cash']
  LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I(account_id, created_at)', 'idx_' || t || '_account', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (is_account_member(account_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (is_account_member(account_id, ''agent''))', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (is_account_member(account_id, ''agent'')) WITH CHECK (is_account_member(account_id, ''agent''))', t || '_update', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (is_account_member(account_id, ''agent''))', t || '_delete', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.atelie_touch_stage()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.stage IS DISTINCT FROM OLD.stage THEN
    NEW.stage_since := now();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS atelie_orders_stage ON public.atelie_orders;
CREATE TRIGGER atelie_orders_stage BEFORE UPDATE ON public.atelie_orders
  FOR EACH ROW EXECUTE FUNCTION public.atelie_touch_stage();

-- Recebimento e compra mexem em duas tabelas: uma transação só, com a RLS de quem chama.
CREATE OR REPLACE FUNCTION public.atelie_receive_payment(p_order UUID, p_amount NUMERIC, p_day DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o atelie_orders%ROWTYPE;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'invalid amount' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE atelie_orders SET paid = paid + p_amount
    WHERE id = p_order AND paid + p_amount <= price RETURNING * INTO o;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order not found or amount above balance' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO atelie_cash(account_id, description, category, amount, happened_on)
    VALUES (o.account_id, o.customer || ': ' || o.item, 'Vendas', p_amount, p_day);
END;
$$;

CREATE OR REPLACE FUNCTION public.atelie_receive_supply(p_supply UUID, p_day DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  s atelie_supplies%ROWTYPE;
BEGIN
  UPDATE atelie_supplies SET received = true
    WHERE id = p_supply AND NOT received RETURNING * INTO s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'supply not found or already received' USING ERRCODE = 'check_violation';
  END IF;
  IF s.amount > 0 THEN
    INSERT INTO atelie_cash(account_id, description, category, amount, happened_on)
      VALUES (s.account_id, s.supplier || ': ' || s.item, 'Material', -s.amount, p_day);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.atelie_receive_payment(UUID, NUMERIC, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.atelie_receive_supply(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.atelie_receive_payment(UUID, NUMERIC, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.atelie_receive_supply(UUID, DATE) TO authenticated;

-- Mesma função da 047, agora contando os dados do ateliê: sem isto, aceitar
-- um convite apagaria a conta antiga junto com eles.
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
