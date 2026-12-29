import { checkAccount, readCookie, requestUser, requireOrigin } from "./http.server";
import { liveStore } from "./store.server";

/** The signed-in wallet account behind a request cookie, for the Connections API. */
export async function sessionActor(
  req: Request,
): Promise<{ id: string; operator: boolean } | null> {
  if (!readCookie(req)) return null;
  if (req.method !== "GET") requireOrigin(req);
  const user = await requestUser(liveStore, req);
  checkAccount(req, user);
  return user ? { id: user.id, operator: user.operator } : null;
}
