// Why an emailed link did not sign the reader in: the code the callback route sends, and the line the error page prints.

const EXPIRED = "The link has expired or was already used.";

/** What the callback and confirm routes send; anything else gets one general line. */
const DETAIL: Record<string, string> = {
  missing_code: "The link is incomplete.",
  missing_token_hash_or_type: "The link is incomplete.",
  exchange_failed: "The link could not be used.",
  verify_failed: "The link could not be used.",
  otp_expired: EXPIRED,
  "Email link is invalid or has expired": EXPIRED,
};

/** A callback URL with no sign-in code: the reason Supabase put on it, else that the code is missing. */
export const callbackFailure = (params: URLSearchParams): string =>
  params.get("error_code") || params.get("error_description") || params.get("error") || "missing_code";

export const authErrorLine = (error: string | undefined): string =>
  (error && Object.hasOwn(DETAIL, error) && DETAIL[error]) || "Sign-in could not be completed.";
