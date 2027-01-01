import assert from "node:assert/strict";
import { test } from "node:test";
import { authErrorLine, callbackFailure } from "@/lib/auth-error";

const line = (query: string) => authErrorLine(callbackFailure(new URLSearchParams(query)));

test("an expired link says so, with or without Supabase's error code", () => {
  const description = "error_description=Email+link+is+invalid+or+has+expired";
  assert.equal(line(`error=access_denied&error_code=otp_expired&${description}`), "The link has expired or was already used.");
  assert.equal(line(`error=access_denied&${description}`), "The link has expired or was already used.");
});

test("a link with nothing on it is incomplete, and any other refusal gets the general line", () => {
  assert.equal(line("next=/profile"), "The link is incomplete.");
  assert.equal(line("error=server_error"), "Sign-in could not be completed.");
  assert.equal(authErrorLine("constructor"), "Sign-in could not be completed.");
  assert.equal(authErrorLine(undefined), "Sign-in could not be completed.");
});
