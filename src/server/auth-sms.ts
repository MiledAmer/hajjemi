"use server";

// SMS steps of the login page: second factor and forgotten password.
import { auth, clerkClient } from "@clerk/nextjs/server";
import { z } from "zod";
import { db } from "@/server/db";
import { sendOtp, smsAllowed, validateOtp } from "@/server/sms";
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
const TOO_MANY = "Trop de codes demandés. Réessayez plus tard.";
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
    role: user?.role === "BARBER" ? ("barbier" as const) : ("client" as const),
    verified: await isPhoneVerified(userId),
  };
}

/** Second factor, step 1: after the password, text a code to the account. */
export async function sendLoginCode() {
  const user = await signedInUser();
  if (!user?.phone) {
    return { error: "Aucun numéro de téléphone n'est lié à ce compte." };
  }
  await clearPhoneVerified();
  try {
    if (!(await smsAllowed())) return { error: TOO_MANY };
    if (!(await sendOtp(user.phone))) return { error: TOO_MANY };
  } catch (e) {
    console.error("sendLoginCode error:", e);
    return { error: SMS_FAILED };
  }
  return { error: null, phoneEnd: user.phone.slice(-2) };
}

/** Second factor, step 2. */
export async function verifyLoginCode(input: string) {
  const code = codeSchema.safeParse(input);
  if (!code.success) return { error: BAD_CODE };
  const user = await signedInUser();
  if (!user?.clerkId || !user.phone) return { error: "Non connecté." };
  if (!(await validateOtp(user.phone, code.data))) return { error: BAD_CODE };
  await markPhoneVerified(user.clerkId);
  return { error: null };
}

/** Forgotten password, step 1. Same answer whether or not the number exists. */
export async function requestPasswordReset(input: string) {
  const phone = phoneSchema.safeParse(input);
  if (!phone.success) return { error: "Le numéro doit contenir 8 chiffres." };
  try {
    if (!(await smsAllowed())) return { error: TOO_MANY };
    const user = await db.user.findUnique({ where: { phone: phone.data } });
    if (user?.clerkId && !(await sendOtp(phone.data))) {
      return { error: TOO_MANY };
    }
  } catch (e) {
    console.error("requestPasswordReset error:", e);
    return { error: SMS_FAILED };
  }
  return { error: null };
}

/** Forgotten password, step 2. Returns the email so the page can sign in. */
export async function resetPassword(input: {
  phone: string;
  code: string;
  password: string;
}) {
  const parsed = z
    .object({
      phone: phoneSchema,
      code: codeSchema,
      password: z
        .string()
        .min(8, "Le mot de passe doit contenir au moins 8 caractères."),
    })
    .safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Formulaire invalide." };
  }
  const { phone, code, password } = parsed.data;
  if (!(await validateOtp(phone, code))) return { error: BAD_CODE };
  const user = await db.user.findUnique({ where: { phone } });
  if (!user?.clerkId || !user.email) return { error: BAD_CODE };
  try {
    const client = await clerkClient();
    await client.users.updateUser(user.clerkId, {
      password,
      signOutOfOtherSessions: true,
    });
  } catch (e) {
    console.error("resetPassword error:", e);
    // The code is used up, so the page must ask for a new one.
    return {
      error: "Mot de passe refusé, choisissez-en un autre.",
      codeUsed: true,
    };
  }
  await markPhoneVerified(user.clerkId);
  return { error: null, email: user.email };
}
