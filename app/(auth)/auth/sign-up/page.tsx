import type { Metadata } from "next";
import { SignUpForm } from "@/components/sign-up-form";
import { isSafeAuthNextPath } from "@/lib/site-url";

export const metadata: Metadata = { title: "Create account" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const next =
    params.next && isSafeAuthNextPath(params.next) ? params.next : undefined;

  return <SignUpForm next={next} />;
}
