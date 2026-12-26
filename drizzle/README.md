# Who can read a lab record?

The [initial SQL migration](migrations/0000_lab_storage.sql) defines the PostgreSQL tables, grants, row-level policies and functions. The generated `schema.ts` stub is empty. Review the SQL before generating or applying a schema diff.

| Record | Read access through table policies | How access changes |
| --- | --- | --- |
| `projects` | Owner | The owner can separately share the saved project through `get_shared_project`. Anyone with the current token can retrieve it. |
| `experiments` | Owner and current members | The owner can change the experiment or remove a member. |
| `experiment_members` | Owners see their experiment's membership. A member can read their own record. | A signed-in user can accept an active invitation through `join_experiment`. Members can leave. |
| `experiment_entries` | Participants in that experiment | Participants can submit their own trials and reviews. The author or owner can remove an entry. |

**Revoking an invitation and removing a participant are separate operations.** The invitation token controls entry to the experiment. A membership row controls continued access. To check both, revoke an invite, try joining from a fresh account, then remove an existing member and check access again.

[Account setup](../README.md#accounts-sync-and-sharing) · [Sync implementation](../src/lib/lab/cloud.ts)
