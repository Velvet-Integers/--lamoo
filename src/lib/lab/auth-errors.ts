// Sign-in failures are shown in the app's own words. The upstream message is
// never displayed, because it can name services or leak account details.
export type AuthAction = "sign-in" | "sign-up" | "google";
type Upstream = { code?: unknown; status?: unknown; name?: unknown } | null | undefined;

const byCode: Record<string, string> = {
  invalid_credentials: "That email and password do not match an account. Check both and try again.",
  email_not_confirmed: "Confirm your address from the email we sent, then sign in.",
  user_already_exists: "An account with this email already exists. Sign in instead.",
  email_exists: "An account with this email already exists. Sign in instead.",
  weak_password: "Choose a unique password with at least 8 characters.",
  email_address_invalid: "Enter a valid email address.",
  validation_failed: "Check the email address and password, then try again.",
  signup_disabled: "New accounts cannot be created right now. Try again later.",
  email_provider_disabled: "Email sign-in is not available right now. Use Google instead.",
  user_banned: "This account cannot sign in. Contact the person who runs this lab.",
  over_request_rate_limit: "Too many attempts. Wait a minute and try again.",
  over_email_send_rate_limit: "Too many attempts. Wait a minute and try again.",
};

const fallback: Record<AuthAction, string> = {
  "sign-in": "Sign-in did not go through. Check your details and try again.",
  "sign-up": "The account could not be created. Check your details and try again.",
  google: "Google sign-in did not finish. Try again, or use email below.",
};

export function authMessage(error: Upstream, action: AuthAction): string {
  const code = typeof error?.code === "string" ? error.code : "";
  const known = Object.hasOwn(byCode, code) ? byCode[code] : undefined;
  if (known) return known;
  if (error?.status === 429) return "Too many attempts. Wait a minute and try again.";
  if (error?.name === "AuthRetryableFetchError" || error?.status === 0)
    return "The sign-in service could not be reached. Check your connection and try again.";
  return fallback[action];
}
