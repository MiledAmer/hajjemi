"use server";

// SMS steps of the login page: phone + code login, and re-check of a half-open session.
import { auth, clerkClient } from "@clerk/nextjs/server";
import { z } from "zod";
import { emailSchema } from "@/lib/email";
import { db } from "@/server/db";
import { codeRequestLimit, sendOtp, validateOtp } from "@/server/sms";
import {
  clearPhoneVerified,
  isPhoneVerified,
  markPhoneVerified,
} from "@/server/two-factor";

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\d{8}$/, "Le numéro doit contenir 8 chiffres.");
const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Le code contient 6 chiffres.");

const SMS_FAILED = "Impossible d'envoyer le SMS. Réessayez.";
const BAD_CODE = "Code incorrect ou expiré.";

async function signedInUser() {
  const { userId } = await auth();
  if (!userId) return null;
  return db.user.findUnique({ where: { clerkId: userId } });
}

/** Role and SMS status of the current Clerk session (null when signed out). */
export async function getLoginState() {
  const { userId } = await auth();
  if (!userId) return null;
  const user = await db.user.findUnique({ where: { clerkId: userId } });
  return {
    // Guests land in the barber area too, which shows them a waiting screen.
    role:
      user?.role === "BARBER" || user?.role === "GUEST"
        ? ("barbier" as const)
        : ("client" as const),
    verified: await isPhoneVerified(userId),
  };
}

/** Signed-in session without the SMS cookie (expired): text a code to the account. */
export async function sendLoginCode() {
  const user = await signedInUser();
  if (!user?.phone) {
    return { error: "Aucun numéro de téléphone n'est lié à ce compte." };
  }
  await clearPhoneVerified();
  try {
    const blocked = (await codeRequestLimit()) ?? (await sendOtp(user.phone));
    if (blocked) return { error: blocked };
  } catch (e) {
    console.error("sendLoginCode error:", e);
    return { error: SMS_FAILED };
  }
  return { error: null, phoneEnd: user.phone.slice(-2) };
}

/** Same case, step 2. */
export async function verifyLoginCode(input: string) {
  const code = codeSchema.safeParse(input);
  if (!code.success) return { error: BAD_CODE };
  const user = await signedInUser();
  if (!user?.clerkId || !user.phone) return { error: "Non connecté." };
  if (!(await validateOtp(user.phone, code.data))) return { error: BAD_CODE };
  await markPhoneVerified(user.clerkId);
  return { error: null };
}

/**
 * Barber fallback when the phone is lost: Clerk has just signed them in with a
 * code sent to their email. Accepted only for a barber whose Clerk account has
 * no password and whose first factor is minutes old, so that factor can only
 * be our SMS ticket or Clerk's email code, never an old password.
 */
export async function confirmEmailLogin() {
  const { userId, factorVerificationAge } = await auth();
  if (!userId) return { error: "Non connecté." };
  const user = await db.user.findUnique({ where: { clerkId: userId } });
  if (user?.role !== "BARBER") {
    return { error: "La connexion par e-mail est réservée aux barbiers." };
  }
  const age = factorVerificationAge?.[0] ?? -1;
  const clerkUser = await (await clerkClient()).users.getUser(userId);
  if (age < 0 || age > 5 || clerkUser.passwordEnabled) {
    return {
      error: "Connexion par e-mail impossible pour ce compte. Contactez-nous.",
    };
  }
  await markPhoneVerified(userId);
  return { error: null };
}

/**
 * Phone login, step 1. Texts a code only to a number that has an account, so
 * no textbee SMS is spent on typos. The per-IP limit runs first so the "no
 * account" answer can't be used to scan numbers quickly.
 */
export async function requestLoginCode(input: string) {
  const phone = phoneSchema.safeParse(input);
  if (!phone.success) return { error: "Le numéro doit contenir 8 chiffres." };
  try {
    const limited = await codeRequestLimit();
    if (limited) return { error: limited };
    const user = await db.user.findUnique({ where: { phone: phone.data } });
    if (!user?.clerkId) return { error: "Aucun compte n'est lié à ce numéro." };
    const blocked = await sendOtp(phone.data);
    if (blocked) return { error: blocked };
  } catch (e) {
    console.error("requestLoginCode error:", e);
    return { error: SMS_FAILED };
  }
  return { error: null };
}

/** Email fallback, step 1: the page asks Clerk for a code only if this is a
 * barber's address. Same per-IP limit as SMS codes. */
export async function checkBarberEmail(input: string) {
  const email = emailSchema.safeParse(input);
  if (!email.success) return { error: "Adresse e-mail invalide." };
  const limited = await codeRequestLimit();
  if (limited) return { error: limited };
  const barber = await db.user.findFirst({
    where: {
      email: { equals: email.data, mode: "insensitive" },
      role: "BARBER",
      clerkId: { not: null },
    },
  });
  if (!barber) {
    return { error: "Aucun compte barbier n'est lié à cette adresse." };
  }
  return { error: null };
}

/** Phone login, step 2. Returns a one-shot Clerk ticket the page signs in with. */
export async function verifyPhoneLogin(input: { phone: string; code: string }) {
  const parsed = z
    .object({ phone: phoneSchema, code: codeSchema })
    .safeParse(input);
  if (!parsed.success) return { error: BAD_CODE };
  const { phone, code } = parsed.data;
  if (!(await validateOtp(phone, code))) return { error: BAD_CODE };
  const user = await db.user.findUnique({ where: { phone } });
  if (!user?.clerkId) return { error: BAD_CODE };
  try {
    const client = await clerkClient();
    const { token } = await client.signInTokens.createSignInToken({
      userId: user.clerkId,
      expiresInSeconds: 60,
    });
    await markPhoneVerified(user.clerkId);
    return { error: null, ticket: token };
  } catch (e) {
    console.error("verifyPhoneLogin error:", e);
    return { error: SMS_FAILED };
  }
}
