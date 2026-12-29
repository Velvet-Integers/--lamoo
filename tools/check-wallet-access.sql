-- Run in a disposable database after the migrations. Nothing persists.
-- Use an administrator that can SET ROLE service_role.
BEGIN;
DO $$
DECLARE
  t text;
  r text;
  p text;
BEGIN
  FOREACH t IN ARRAY ARRAY['projects','experiments','experiment_entries','experiment_members','wallet_links','wallet_challenges','wallet_sessions','experiment_invites'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass) THEN
      RAISE EXCEPTION 'Missing row security on %', t;
    END IF;
    FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
      FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE'] LOOP
        IF has_table_privilege(r, 'public.' || t, p) THEN
          RAISE EXCEPTION '% has % on %', r,p,t;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  FOR r IN SELECT unnest(ARRAY['anon','authenticated']) LOOP
    IF has_function_privilege(r, 'public.join_experiment(text,text)', 'EXECUTE') OR
       NOT has_function_privilege(r, 'public.get_shared_project(text)', 'EXECUTE') THEN
      RAISE EXCEPTION 'Unexpected invitation or public share access for %', r;
    END IF;
    FOREACH p IN ARRAY ARRAY['public.user_experiment_ids()', 'public.owned_experiment_ids()'] LOOP
      IF has_function_privilege(r, p, 'EXECUTE') IS DISTINCT FROM (r = 'authenticated') THEN
        RAISE EXCEPTION 'Unexpected access to % for %', p, r;
      END IF;
    END LOOP;
    IF has_function_privilege(r, 'public.wallet_replace_primary(uuid,text)', 'EXECUTE') THEN
      RAISE EXCEPTION '% can replace a wallet', r;
    END IF;
  END LOOP;
END $$;

SET LOCAL ROLE service_role;
DO $$
DECLARE
  account uuid := gen_random_uuid();
  peer uuid := gen_random_uuid();
  -- Storage constraints are exercised here. The HTTP tests sign with real ephemeral keys.
  original text := translate(replace(gen_random_uuid()::text,'-',''),'0','z');
  spare text := translate(replace(gen_random_uuid()::text,'-',''),'0','z');
  replacement text := translate(replace(gen_random_uuid()::text,'-',''),'0','z');
  foreign_key_address text := translate(replace(gen_random_uuid()::text,'-',''),'0','z');
  my_project uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.wallet_links(user_id,address,kind)
    VALUES (account,original,'primary'),(account,spare,'recovery'),(peer,foreign_key_address,'primary');
  INSERT INTO public.projects(id,owner_id,data) VALUES(my_project,account,'{}');
  INSERT INTO public.wallet_sessions(token_hash,user_id,address,expires_at)
    VALUES(repeat(replace(gen_random_uuid()::text,'-',''),2),account,original,now()+interval '5 minutes'),
          (repeat(replace(gen_random_uuid()::text,'-',''),2),peer,foreign_key_address,now()+interval '5 minutes');
  BEGIN
    PERFORM public.wallet_replace_primary(account,foreign_key_address);
    RAISE EXCEPTION 'Address already in use was reassigned';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF NOT EXISTS(SELECT FROM public.wallet_links WHERE user_id=account AND address=original AND revoked_at IS NULL)
    OR NOT EXISTS(SELECT FROM public.wallet_sessions WHERE user_id=account AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'A failed rotation changed the original account';
  END IF;
  PERFORM public.wallet_replace_primary(account,replacement);
  IF EXISTS(SELECT FROM public.wallet_sessions WHERE user_id=account AND revoked_at IS NULL)
    OR EXISTS(SELECT FROM public.wallet_links WHERE address=original AND revoked_at IS NULL)
    OR NOT EXISTS(SELECT FROM public.wallet_links WHERE user_id=account AND address=replacement AND kind='primary' AND revoked_at IS NULL)
    OR NOT EXISTS(SELECT FROM public.projects WHERE id=my_project AND owner_id=account)
    OR NOT EXISTS(SELECT FROM public.wallet_sessions WHERE user_id=peer AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'Primary rotation failed to preserve ownership or invalidate only its own sessions';
  END IF;
END $$;

-- Exercise the original row-level helpers from two different accounts.
-- A prior browser session must never see other users' IDs or read the rows.
SELECT set_config('test.reader',gen_random_uuid()::text,true),
       set_config('test.peer',gen_random_uuid()::text,true),
       set_config('test.owned',gen_random_uuid()::text,true),
       set_config('test.joined',gen_random_uuid()::text,true);
INSERT INTO public.experiments(id,owner_id,data) VALUES
  (current_setting('test.owned')::uuid,current_setting('test.reader')::uuid,'{}'),
  (current_setting('test.joined')::uuid,current_setting('test.peer')::uuid,'{}'),
  (gen_random_uuid(),current_setting('test.peer')::uuid,'{}');
INSERT INTO public.experiment_members(experiment_id,user_id) VALUES
  (current_setting('test.joined')::uuid,current_setting('test.reader')::uuid),
  (current_setting('test.owned')::uuid,current_setting('test.peer')::uuid);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('test.reader'),true),
       set_config('request.jwt.claims',json_build_object('sub',current_setting('test.reader'))::text,true);
DO $$
BEGIN
  IF ARRAY(SELECT public.owned_experiment_ids()) IS DISTINCT FROM ARRAY[current_setting('test.owned')::uuid]
     OR ARRAY(SELECT public.user_experiment_ids()) IS DISTINCT FROM ARRAY[current_setting('test.joined')::uuid] THEN
    RAISE EXCEPTION 'Experiment IDs escaped the authenticated account scope';
  END IF;
  BEGIN
    PERFORM data FROM public.experiments WHERE id=current_setting('test.owned')::uuid;
    RAISE EXCEPTION 'Legacy client can still read an experiment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
ROLLBACK;
