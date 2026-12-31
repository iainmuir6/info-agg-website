import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/forgot-password-form";
import { isSafeAuthNextPath } from "@/lib/site-url";

export const metadata: Metadata = { title: "Reset password" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const next =
    params.next && isSafeAuthNextPath(params.next) ? params.next : undefined;

  return <ForgotPasswordForm next={next} />;
}
