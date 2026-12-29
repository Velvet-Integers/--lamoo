-- Apply at the wallet cutover. The old browser JWT can identify a migrating
-- account only. It cannot read or edit private records after the switch.
-- The new server authenticates a wallet session and authorises each operation.
REVOKE ALL PRIVILEGES ON public.projects, public.experiments,
  public.experiment_members, public.experiment_entries FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.join_experiment(text,text),
  public.user_experiment_ids(), public.owned_experiment_ids()
  FROM PUBLIC, anon, authenticated;
-- Preserve public share URLs. This function returns only the record matching
-- an active share token. It never accepts an account ID.
GRANT EXECUTE ON FUNCTION public.get_shared_project(text) TO anon, authenticated, service_role;
