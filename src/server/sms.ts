// OTP by SMS through textbee (https://textbee.dev), an SMS gateway that sends
// from our own Android phone. textbee only delivers text, so the code is
// generated, stored (hashed) and checked here.
import { createHash, randomInt } from "node:crypto";
import { headers } from "next/headers";
import { env } from "@/env";
import { db } from "@/server/db";

const TTL_MS = 5 * 60_000;
const RESEND_AFTER_MS = 60_000;
const MAX_ATTEMPTS = 5;

/** Normalize a Tunisian number to E.164 (+216XXXXXXXX). Accepts "12345678",
 * "216 12 345 678", "+21612345678". Throws on anything else. */
export function toTunisianE164(input: string): string {
  const digits = input
    .replace(/[\s.-]/g, "")
    .replace(/^\+/, "")
    .replace(/^00/, "");
  const local = digits.startsWith("216") ? digits.slice(3) : digits;
  if (!/^\d{8}$/.test(local)) {
    throw new Error(`Numéro de téléphone tunisien invalide: ${input}`);
  }
  return `+216${local}`;
}

const hashCode = (code: string) =>
  createHash("sha256").update(code).digest("hex");

async function sendSms(to: string, message: string): Promise<void> {
  if (!env.TEXTBEE_API_URL || !env.TEXTBEE_API_KEY || !env.TEXTBEE_DEVICE_ID) {
    throw new Error("textbee is not configured");
  }
  const res = await fetch(`${env.TEXTBEE_API_URL}/gateway/send-sms`, {
    method: "POST",
    headers: {
      "x-api-key": env.TEXTBEE_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      deviceId: env.TEXTBEE_DEVICE_ID,
      recipients: [to],
      message,
    }),
  });
  if (!res.ok) {
    throw new Error(
      `textbee send-sms failed: ${res.status} ${await res.text()}`,
    );
  }
}

// ponytail: per-IP SMS limit kept in memory, so per server instance and reset
// on restart; move to the DB if we run serverless or several instances. Relies
// on the host (Vercel, nginx) setting x-forwarded-for.
const smsByIp = new Map<string, number[]>();
/** Per-IP limit on code requests: an error message, or null if allowed. */
export async function codeRequestLimit(): Promise<string | null> {
  const forwarded = (await headers()).get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() ?? "unknown";
  const hourAgo = Date.now() - 60 * 60_000;
  const recent = (smsByIp.get(ip) ?? []).filter((t) => t > hourAgo);
  // 10, not fewer: many mobile users share one carrier IP.
  if (recent.length >= 10) {
    return "Trop de demandes de code depuis votre connexion (10 par heure). Réessayez dans une heure.";
  }
  smsByIp.set(ip, [...recent, Date.now()]);
  return null;
}

// textbee free plan: 50 SMS/day, 300/month. Rolling windows, with a margin for
// tests sent from the textbee dashboard.
const DAY_MS = 24 * 60 * 60_000;
const QUOTAS = [
  {
    ms: 60_000,
    max: 5,
    error: "Le service SMS est très sollicité. Réessayez dans une minute.",
  },
  {
    ms: DAY_MS,
    max: 45,
    error: "Le service SMS a atteint sa limite du jour. Réessayez demain.",
  },
  {
    ms: 30 * DAY_MS,
    max: 290,
    error: "Le service SMS a atteint sa limite du mois. Contactez-nous.",
  },
];
const PER_PHONE_PER_DAY = 5;

/** Books one SMS in the log: its id, or the error of the first limit it would
 * exceed. The row is inserted before counting so parallel requests can't both
 * slip through. */
async function reserveSms(
  phone: string,
): Promise<{ id: string } | { error: string }> {
  const { id } = await db.smsLog.create({ data: { phone } });
  const since = (ms: number) => ({ gt: new Date(Date.now() - ms) });
  const [phoneCount, ...globalCounts] = await Promise.all([
    db.smsLog.count({ where: { phone, sentAt: since(DAY_MS) } }),
    ...QUOTAS.map(({ ms }) =>
      db.smsLog.count({ where: { sentAt: since(ms) } }),
    ),
  ]);
  const error =
    phoneCount > PER_PHONE_PER_DAY
      ? `Ce numéro a déjà reçu ${PER_PHONE_PER_DAY} codes aujourd'hui. Réessayez demain.`
      : QUOTAS.find((q, i) => globalCounts[i]! > q.max)?.error;
  if (!error) return { id };
  await releaseSms(id);
  return { error };
}

const releaseSms = (id: string) => db.smsLog.deleteMany({ where: { id } });

/** Sends a 6-digit code, unless one was sent less than a minute ago (it is still
 * usable). Returns the error message of the SMS limit reached, or null. Callers
 * check codeRequestLimit() first. */
export async function sendOtp(phoneNumber: string): Promise<string | null> {
  const phone = toTunisianE164(phoneNumber);
  const reserved = await reserveSms(phone);
  if ("error" in reserved) return reserved.error;
  const reservation = reserved.id;
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const data = {
    codeHash: hashCode(code),
    expiresAt: new Date(Date.now() + TTL_MS),
    sentAt: new Date(),
    attempts: 0,
  };

  // Replace an old code, or create the first one; both are atomic.
  const { count } = await db.otp.updateMany({
    where: { phone, sentAt: { lt: new Date(Date.now() - RESEND_AFTER_MS) } },
    data,
  });
  if (count === 0) {
    const created = await db.otp.createMany({
      data: { phone, ...data },
      skipDuplicates: true,
    });
    if (created.count === 0) {
      await releaseSms(reservation); // nothing sent
      return null;
    }
  }

  try {
    await sendSms(phone, `Hajjemi: votre code de vérification est ${code}`);
  } catch (error) {
    await db.otp.deleteMany({ where: { phone } }); // let the user retry now
    await releaseSms(reservation);
    throw error;
  }
  return null;
}

/** True if the code matches. Single use, expires, limited attempts. */
export async function validateOtp(
  phoneNumber: string,
  code: string,
): Promise<boolean> {
  const phone = toTunisianE164(phoneNumber);
  // Count the attempt before comparing so parallel guesses can't skip the limit.
  const { count } = await db.otp.updateMany({
    where: {
      phone,
      expiresAt: { gt: new Date() },
      attempts: { lt: MAX_ATTEMPTS },
    },
    data: { attempts: { increment: 1 } },
  });
  if (count === 0) return false;

  const deleted = await db.otp.deleteMany({
    where: { phone, codeHash: hashCode(code) },
  });
  return deleted.count === 1;
}
