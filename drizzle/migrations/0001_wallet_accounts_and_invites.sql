CREATE TABLE public.wallet_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  address text NOT NULL CHECK (address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  kind text NOT NULL CHECK (kind IN ('primary','recovery')),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX wallet_links_address_active ON public.wallet_links (address) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX wallet_links_user_kind_active ON public.wallet_links (user_id, kind) WHERE revoked_at IS NULL;
CREATE INDEX wallet_links_user_idx ON public.wallet_links (user_id);
REVOKE ALL ON public.wallet_links FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.wallet_links TO service_role;
ALTER TABLE public.wallet_links ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.wallet_challenges (
  nonce text PRIMARY KEY CHECK (length(nonce) >= 32),
  address text NOT NULL,
  intent text NOT NULL,
  subject text,
  user_id uuid,
  origin text NOT NULL,
  message text NOT NULL,
  ip_hash text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);
CREATE INDEX wallet_challenges_address_idx ON public.wallet_challenges (address, created_at);
CREATE INDEX wallet_challenges_ip_idx ON public.wallet_challenges (ip_hash, created_at);
CREATE INDEX wallet_challenges_created_idx ON public.wallet_challenges (created_at);
REVOKE ALL ON public.wallet_challenges FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.wallet_challenges TO service_role;
ALTER TABLE public.wallet_challenges ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.wallet_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  user_id uuid NOT NULL,
  address text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX wallet_sessions_user_idx ON public.wallet_sessions (user_id);
CREATE INDEX wallet_sessions_expires_idx ON public.wallet_sessions (expires_at);
REVOKE ALL ON public.wallet_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.wallet_sessions TO service_role;
ALTER TABLE public.wallet_sessions ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.experiment_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experiment_id uuid NOT NULL REFERENCES public.experiments(id) ON DELETE CASCADE,
  address text NOT NULL CHECK (address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  role text NOT NULL DEFAULT 'contributor' CHECK (role IN ('contributor','observer')),
  invited_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  accepted_by uuid,
  declined_at timestamptz,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX experiment_invites_open ON public.experiment_invites (experiment_id, address) WHERE revoked_at IS NULL AND declined_at IS NULL;
CREATE INDEX experiment_invites_address_idx ON public.experiment_invites (address) WHERE revoked_at IS NULL AND declined_at IS NULL AND accepted_at IS NULL;
REVOKE ALL ON public.experiment_invites FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.experiment_invites TO service_role;
ALTER TABLE public.experiment_invites ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.experiment_members
  ADD COLUMN role text NOT NULL DEFAULT 'contributor' CHECK (role IN ('contributor','observer')),
  ADD COLUMN address text;

CREATE OR REPLACE FUNCTION public.wallet_replace_primary(_user uuid, _address text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE _id uuid;
BEGIN
  UPDATE public.wallet_links SET revoked_at = now()
    WHERE user_id = _user AND kind = 'primary' AND revoked_at IS NULL;
  INSERT INTO public.wallet_links (user_id, address, kind) VALUES (_user, _address, 'primary') RETURNING id INTO _id;
  UPDATE public.wallet_sessions SET revoked_at = now() WHERE user_id = _user AND revoked_at IS NULL;
  RETURN _id;
END $$;
REVOKE EXECUTE ON FUNCTION public.wallet_replace_primary(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wallet_replace_primary(uuid, text) TO service_role;