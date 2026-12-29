# Who can read a lab record?

Apply the [base schema](migrations/0000_lab_storage.sql), [wallet tables](migrations/0001_wallet_accounts_and_invites.sql) and [wallet cutover](migrations/0002_wallet_only_storage.sql) in order. The generated schema stub is empty. Review the SQL before generating a diff.

The wallet server validates the session cookie and checks the active primary wallet for every private operation. Only the server has the service credential. The cutover removes direct table access from browser roles. A valid earlier browser session and a separate signed wallet challenge can move an account to wallet sign-in while preserving its ID.

The original row-level security policies reference `user_experiment_ids()` and `owned_experiment_ids()`. An earlier authenticated session may still list the IDs of experiments it owns or belongs to. It cannot use the old invitation function, fetch private rows or write directly to the tables. Anonymous clients cannot call either ID helper.

| Record | Access through the wallet server |
| --- | --- |
| `projects` | Only the owner can sync a project. Anyone with its active share token can retrieve the shared record through `get_shared_project`. |
| `experiments` | The owner edits the experiment. Members can read it without seeing its team link token. |
| `experiment_members` | Owners manage membership. Members can leave. Observers can read trials but cannot contribute. |
| `experiment_entries` | Owners and contributors submit trials and reviews. Entry removal requires the author or owner. |
| `experiment_invites` | Owners manage invitations. The intended wallet can accept or decline. Revoking an accepted invitation removes access. |
| `wallet_links` | A stable private ID has one primary wallet and at most one active recovery address. A recovery wallet cannot start a normal session. |
| `wallet_challenges` and `wallet_sessions` | The server consumes challenges once and stores session token digests. Primary rotation revokes all sessions in the same database transaction. |

Revoking a legacy invitation link closes that link. Remove existing members separately. Removing access cannot recall an earlier download.

[Account setup](../README.md#accounts-sync-and-sharing) · [Authorisation checks](../src/lib/lab/account/workspace.server.ts) · [Database checks](../tools/check-wallet-access.sql)
