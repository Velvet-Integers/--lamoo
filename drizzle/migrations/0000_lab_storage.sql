
CREATE TABLE public.projects (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL DEFAULT '',
  data jsonb NOT NULL,
  share_token text UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT projects_data_size CHECK (pg_column_size(data) < 3000000),
  CONSTRAINT projects_share_token_len CHECK (share_token IS NULL OR length(share_token) >= 32)
);
CREATE INDEX projects_owner_idx ON public.projects (owner_id, updated_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects TO authenticated;
GRANT ALL ON public.projects TO service_role;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read projects" ON public.projects FOR SELECT TO authenticated USING (owner_id = (select auth.uid()));
CREATE POLICY "Owners add projects" ON public.projects FOR INSERT TO authenticated WITH CHECK (owner_id = (select auth.uid()));
CREATE POLICY "Owners edit projects" ON public.projects FOR UPDATE TO authenticated USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));
CREATE POLICY "Owners delete projects" ON public.projects FOR DELETE TO authenticated USING (owner_id = (select auth.uid()));

CREATE TABLE public.experiments (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL DEFAULT '',
  data jsonb NOT NULL,
  invite_token text UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT experiments_data_size CHECK (pg_column_size(data) < 3000000),
  CONSTRAINT experiments_invite_token_len CHECK (invite_token IS NULL OR length(invite_token) >= 32)
);
CREATE INDEX experiments_owner_idx ON public.experiments (owner_id, updated_at DESC);

CREATE TABLE public.experiment_members (
  experiment_id uuid NOT NULL REFERENCES public.experiments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  display_name text NOT NULL DEFAULT '',
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (experiment_id, user_id)
);
CREATE INDEX experiment_members_user_idx ON public.experiment_members (user_id, experiment_id);

CREATE TABLE public.experiment_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experiment_id uuid NOT NULL REFERENCES public.experiments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  kind text NOT NULL CHECK (kind IN ('trial','review')),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entries_payload_size CHECK (pg_column_size(payload) < 20000)
);
CREATE INDEX experiment_entries_exp_idx ON public.experiment_entries (experiment_id, created_at);
CREATE INDEX experiment_entries_user_idx ON public.experiment_entries (user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.experiments TO authenticated;
GRANT SELECT, DELETE ON public.experiment_members TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.experiment_entries TO authenticated;
GRANT ALL ON public.experiments, public.experiment_members, public.experiment_entries TO service_role;

CREATE OR REPLACE FUNCTION public.user_experiment_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT experiment_id FROM public.experiment_members WHERE user_id = auth.uid()
$$;
REVOKE EXECUTE ON FUNCTION public.user_experiment_ids() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.user_experiment_ids() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.owned_experiment_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.experiments WHERE owner_id = auth.uid()
$$;
REVOKE EXECUTE ON FUNCTION public.owned_experiment_ids() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.owned_experiment_ids() TO authenticated, service_role;

ALTER TABLE public.experiments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.experiment_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.experiment_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners and members read experiments" ON public.experiments FOR SELECT TO authenticated
  USING (owner_id = (select auth.uid()) OR id IN (select public.user_experiment_ids()));
CREATE POLICY "Owners add experiments" ON public.experiments FOR INSERT TO authenticated WITH CHECK (owner_id = (select auth.uid()));
CREATE POLICY "Owners edit experiments" ON public.experiments FOR UPDATE TO authenticated USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));
CREATE POLICY "Owners delete experiments" ON public.experiments FOR DELETE TO authenticated USING (owner_id = (select auth.uid()));

CREATE POLICY "Members and owners read membership" ON public.experiment_members FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR experiment_id IN (select public.owned_experiment_ids()));
CREATE POLICY "Members leave, owners remove" ON public.experiment_members FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) OR experiment_id IN (select public.owned_experiment_ids()));

CREATE POLICY "Participants read entries" ON public.experiment_entries FOR SELECT TO authenticated
  USING (experiment_id IN (select public.owned_experiment_ids()) OR experiment_id IN (select public.user_experiment_ids()));
CREATE POLICY "Participants add own entries" ON public.experiment_entries FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND (experiment_id IN (select public.owned_experiment_ids()) OR experiment_id IN (select public.user_experiment_ids())));
CREATE POLICY "Authors and owners delete entries" ON public.experiment_entries FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) OR experiment_id IN (select public.owned_experiment_ids()));

CREATE OR REPLACE FUNCTION public.get_shared_project(_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', name, 'data', data, 'updated_at', updated_at)
  FROM public.projects
  WHERE _token IS NOT NULL AND length(_token) >= 32 AND share_token = _token
  LIMIT 1
$$;
REVOKE EXECUTE ON FUNCTION public.get_shared_project(text) FROM public;
GRANT EXECUTE ON FUNCTION public.get_shared_project(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.join_experiment(_token text, _display_name text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid; _owner uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _token IS NULL OR length(_token) < 32 THEN RAISE EXCEPTION 'Invalid invite'; END IF;
  SELECT id, owner_id INTO _id, _owner FROM public.experiments WHERE invite_token = _token;
  IF _id IS NULL THEN RAISE EXCEPTION 'Invite not found or revoked'; END IF;
  IF _owner <> auth.uid() THEN
    INSERT INTO public.experiment_members (experiment_id, user_id, display_name)
    VALUES (_id, auth.uid(), left(coalesce(_display_name, ''), 80))
    ON CONFLICT (experiment_id, user_id) DO UPDATE SET display_name = excluded.display_name;
  END IF;
  RETURN _id;
END $$;
REVOKE EXECUTE ON FUNCTION public.join_experiment(text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.join_experiment(text, text) TO authenticated, service_role;
