// A stale tab can share a cookie with a different account. This header can only
// restrict a request. Identity and permissions always come from the server.
let expected = "guest";
export function expectAccount(id: string | null) {
  expected = id ?? "guest";
}
export function accountHeader() {
  return { "X-Lab-Account": expected };
}

export class AccountError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Calls one account endpoint on this site. The session is an HttpOnly cookie the page cannot read. */
export async function call<T>(
  action: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  let r: Response;
  try {
    r = await fetch("/api/account/" + action, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...accountHeader(), ...headers },
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new AccountError(
      "The account service could not be reached. Check your connection and try again.",
      0,
    );
  }
  const value = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !value)
    throw new AccountError(
      value?.error || "The account service did not answer (" + r.status + ").",
      r.status,
    );
  return value;
}
