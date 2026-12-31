"use client";

import { isAuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";

/** Sign in, then back to this page. */
export function goToSignIn() {
  // A full load on purpose: the header still shows the ended session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/auth/login?next=${encodeURIComponent(window.location.pathname)}`);
}

/** The signed-in user's id for a save. When the session has ended, goes to sign in and returns null; throws when the
 *  check itself could not be made (offline), which is a failed save and not a sign-out. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function signedInUserId(supabase: SupabaseClient<any, any, any>): Promise<string | null> {
  const { data, error } = await supabase.auth.getUser();
  if (data.user) return data.user.id;
  if (error && isAuthRetryableFetchError(error)) throw error;
  goToSignIn();
  return null;
}
