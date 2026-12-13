// Proof that this browser passed the SMS check for a given Clerk user: a signed
// httpOnly cookie. session.ts treats a session without it as signed out.
// ponytail: bound to the user, not the Clerk session, so sign-up can set it
// before the session exists; the login page clears it on every password login.
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env } from "@/env";

const COOKIE = "sms_ok";
const MAX_AGE_S = 7 * 24 * 60 * 60;

const sign = (userId: string, expires: string) =>
  createHmac("sha256", env.CLERK_SECRET_KEY)
    .update(`${COOKIE}.${userId}.${expires}`)
    .digest("hex");

export async function markPhoneVerified(clerkUserId: string) {
  const expires = String(Date.now() + MAX_AGE_S * 1000);
  (await cookies()).set(COOKIE, `${expires}.${sign(clerkUserId, expires)}`, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: MAX_AGE_S,
    path: "/",
  });
}

export async function clearPhoneVerified() {
  (await cookies()).delete(COOKIE);
}

export async function isPhoneVerified(clerkUserId: string) {
  const value = (await cookies()).get(COOKIE)?.value ?? "";
  const [expires = "", signature = ""] = value.split(".");
  if (Number(expires) < Date.now()) return false;
  const expected = sign(clerkUserId, expires);
  return (
    signature.length === expected.length &&
    timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  );
}
