import type { Metadata } from "next";
import Link from "next/link";
import { UpdatePasswordForm } from "@/components/update-password-form";
import { AuthPanel, AuthLink } from "@/components/auth/auth-ui";
import { createClient } from "@/lib/supabase/server";
import { isSafeAuthNextPath, withNext } from "@/lib/site-url";

export const metadata: Metadata = { title: "Update password" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const next =
    params.next && isSafeAuthNextPath(params.next) ? params.next : undefined;
  // The reset link has already exchanged its code by the time this renders, so
  // the address is available — it feeds the hidden `username` field the
  // password managers need in order to save against the right account.
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  // The link lapsed, or was opened in another browser: the form could only fail.
  if (!data?.claims) {
    return (
      <AuthPanel
        eyebrow="Reset Password"
        title="Link expired."
        footer={<AuthLink href={withNext("/auth/login", next)}>Sign in</AuthLink>}
      >
        <Link
          href={withNext("/auth/forgot-password", next)}
          className="flex w-full items-center justify-center bg-foreground px-3 py-2.5 text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-background transition-opacity hover:opacity-85"
        >
          Send a new link
        </Link>
      </AuthPanel>
    );
  }
  const email = (data.claims.email as string | undefined) ?? undefined;

  return (
    <AuthPanel
      eyebrow="Reset Password"
      title="Set a new one."
      description={
        email ? (
          <>
            Choose a new password for{" "}
            <span className="text-foreground">{email}</span>. You&apos;ll stay
            signed in on this device.
          </>
        ) : (
          "Choose a new password for your account. You'll stay signed in on this device."
        )
      }
      footer={<AuthLink href="/">Back to the front page</AuthLink>}
    >
      <UpdatePasswordForm email={email} next={next} />
    </AuthPanel>
  );
}
