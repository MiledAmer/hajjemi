"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { clerkClient } from "@clerk/nextjs/server";
import { z } from "zod";
import { db } from "@/server/db";
import { emailSchema } from "@/lib/email";
import { personNameSchema, salonNameSchema } from "@/lib/name";
import { getSessionUser } from "@/server/session";
import { codeRequestLimit, sendOtp, validateOtp } from "@/server/sms";
import { markPhoneVerified } from "@/server/two-factor";
import { DayOfWeek, Governorate, Role } from "../../generated/prisma";

// "Salon Élégance" -> "salon-elegance"; a taken or non-Latin name gets a random
// suffix. Not exported: every export of this file is a public endpoint.
async function uniqueSlug(name: string) {
  const base =
    name
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "barber";
  const taken = await db.barberProfile.findUnique({
    where: { slug: base },
    select: { id: true },
  });
  return taken ? `${base}-${randomBytes(3).toString("hex")}` : base;
}

const signupSchema = z.object({
  role: z.enum(["client", "barbier"]),
  name: personNameSchema,
  phone: z
    .string()
    .trim()
    .regex(/^\d{8}$/, "Le numéro doit contenir 8 chiffres."),
  // Barbers only; clients sign up with a phone number alone.
  email: emailSchema.optional(),
  // SMS code: absent on the first submit, which sends it.
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Le code contient 6 chiffres.")
    .optional(),
  // Barber-only fields
  businessName: salonNameSchema.optional(),
  governorate: z.nativeEnum(Governorate).optional(),
  address: z.string().trim().max(200).optional(),
});

/**
 * Full sign-up, entirely server-side. Without a code it validates the form and
 * texts one (codeSent); with a valid code it creates the Clerk
 * user via the backend API (no captcha / no client session involved), then
 * the linked row(s) in our DB. If the DB write fails the Clerk user is
 * deleted so the two stores never diverge. The page signs the user in
 * afterwards with a one-shot sign-in ticket.
 */
export async function signupUser(input: z.infer<typeof signupSchema>) {
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Formulaire invalide." };
  }
  const data = parsed.data;
  if (data.role === "barbier" && (!data.businessName || !data.governorate)) {
    return { error: "Nom du salon et gouvernorat requis." };
  }

  try {
    if (await db.user.findUnique({ where: { phone: data.phone } })) {
      return { error: "Ce numéro de téléphone est déjà utilisé." };
    }
  } catch (e) {
    console.error("signupUser phone check error:", e);
    return { error: "Erreur lors de l'enregistrement. Réessayez." };
  }

  const client = await clerkClient();

  if (!data.code) {
    try {
      // Check the email before spending an SMS on a sign-up that would fail.
      const existing = data.email
        ? await client.users.getUserList({ emailAddress: [data.email] })
        : null;
      if (existing && existing.data.length > 0) {
        return { error: "Cette adresse e-mail est déjà utilisée." };
      }
      const blocked = (await codeRequestLimit()) ?? (await sendOtp(data.phone));
      if (blocked) return { error: blocked };
    } catch (e) {
      console.error("signupUser sms error:", e);
      return { error: "Impossible d'envoyer le SMS. Réessayez." };
    }
    return { error: null, codeSent: true };
  }

  try {
    if (!(await validateOtp(data.phone, data.code))) {
      return { error: "Code incorrect ou expiré." };
    }
  } catch (e) {
    console.error("signupUser code check error:", e);
    return { error: "Erreur lors de la vérification. Réessayez." };
  }
  // The code is now used up: later failures tell the form to start over.

  let clerkUserId: string;
  try {
    const [firstName, ...rest] = data.name.split(/\s+/);
    const clerkUser = await client.users.createUser({
      emailAddress: data.email ? [data.email] : undefined,
      // Clerk only accepts a sign-in ticket for a user with an identifier, and
      // clients have no email: give everyone a random, never-shown username.
      username: `u_${randomUUID().replaceAll("-", "")}`,
      firstName,
      lastName: rest.join(" ") || undefined,
      // Barbers start on BASIC; mirrored here so plan is readable from the
      // session token like role. DB (Subscription) stays source of truth.
      publicMetadata: {
        role: data.role,
        ...(data.role === "barbier" ? { plan: "BASIC" } : {}),
      },
    });
    clerkUserId = clerkUser.id;
  } catch (e) {
    console.error("signupUser clerk error:", e);
    const clerkMessage = (
      e as { errors?: { message?: string; code?: string }[] }
    ).errors?.[0];
    if (clerkMessage?.code === "form_identifier_exists") {
      return {
        error: "Cette adresse e-mail est déjà utilisée.",
        codeUsed: true,
      };
    }
    return {
      // Clerk's own text is English and cryptic ("is not allowed"); it is logged above.
      error: "Échec de la création du compte. Réessayez plus tard.",
      codeUsed: true,
    };
  }

  try {
    const user = await db.user.create({
      data: {
        clerkId: clerkUserId,
        email: data.email,
        name: data.name,
        phone: data.phone,
        role: data.role === "barbier" ? Role.BARBER : Role.CLIENT,
      },
    });
    if (data.role === "barbier" && data.businessName && data.governorate) {
      await db.barberProfile.create({
        data: {
          userId: user.id,
          businessName: data.businessName,
          slug: await uniqueSlug(data.businessName),
          governorate: data.governorate,
          address: data.address,
          // Default hours: Monday closed (no row), every other day 09:00–20:00.
          availability: {
            create: Object.values(DayOfWeek)
              .filter((d) => d !== DayOfWeek.MONDAY)
              .map((dayOfWeek) => ({
                dayOfWeek,
                startMinute: 9 * 60,
                endMinute: 20 * 60,
              })),
          },
        },
      });
    }
  } catch (e) {
    console.error("signupUser db error:", e);
    // Roll back the Clerk user so email isn't stuck "already used" with no DB row.
    await client.users.deleteUser(clerkUserId).catch(() => undefined);
    // P2002 = unique violation: someone took this phone in the meantime.
    if ((e as { code?: string }).code === "P2002") {
      return {
        error: "Ce numéro de téléphone est déjà utilisé.",
        codeUsed: true,
      };
    }
    return {
      error: "Erreur lors de l'enregistrement. Réessayez.",
      codeUsed: true,
    };
  }
  // The phone was just verified: no second SMS for this first session.
  await markPhoneVerified(clerkUserId);
  try {
    const { token } = await client.signInTokens.createSignInToken({
      userId: clerkUserId,
      expiresInSeconds: 60,
    });
    return { error: null, ticket: token };
  } catch (e) {
    console.error("signupUser ticket error:", e);
    return {
      error: "Compte créé — connectez-vous depuis la page de connexion.",
    };
  }
}

const contactSchema = z.object({
  phone: z
    .string()
    .trim()
    .regex(/^\d{8}$/, "Le numéro doit contenir 8 chiffres."),
  email: emailSchema,
  // SMS code sent to a new phone number: absent on the first submit.
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Le code contient 6 chiffres.")
    .optional(),
});

/**
 * Updates the signed-in user's phone + email. A new phone must be proven with an
 * SMS code (it is the login channel). The email is the Clerk login
 * identifier, so a change is mirrored to Clerk (new address added as verified
 * primary, old ones removed) to keep auth working.
 */
export async function updateBarberContact(
  input: z.infer<typeof contactSchema>,
) {
  const parsed = contactSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Formulaire invalide." };
  }
  const { phone, email, code } = parsed.data;
  const user = await getSessionUser();
  if (!user?.clerkId) return { error: "Non connecté." };

  const phoneTaken = await db.user.findFirst({
    where: { phone, id: { not: user.id } },
  });
  if (phoneTaken) return { error: "Ce numéro de téléphone est déjà utilisé." };

  if (phone !== user.phone) {
    try {
      if (!code) {
        const blocked = (await codeRequestLimit()) ?? (await sendOtp(phone));
        if (blocked) return { error: blocked };
        return { error: null, codeSent: true };
      }
      if (!(await validateOtp(phone, code))) {
        return { error: "Code incorrect ou expiré." };
      }
    } catch (e) {
      console.error("updateBarberContact sms error:", e);
      return { error: "Impossible de vérifier le numéro. Réessayez." };
    }
  }

  if (email !== user.email) {
    const client = await clerkClient();
    try {
      await client.emailAddresses.createEmailAddress({
        userId: user.clerkId,
        emailAddress: email,
        verified: true,
        primary: true,
      });
      const clerkUser = await client.users.getUser(user.clerkId);
      await Promise.all(
        clerkUser.emailAddresses
          .filter((e) => e.emailAddress !== email)
          .map((e) => client.emailAddresses.deleteEmailAddress(e.id)),
      );
    } catch (e) {
      console.error("updateBarberContact clerk error:", e);
      const code = (e as { errors?: { code?: string }[] }).errors?.[0]?.code;
      if (code === "form_identifier_exists") {
        return { error: "Cette adresse e-mail est déjà utilisée." };
      }
      return { error: "Échec de la mise à jour de l'e-mail." };
    }
  }

  try {
    await db.user.update({ where: { id: user.id }, data: { phone, email } });
  } catch (e) {
    console.error("updateBarberContact db error:", e);
    if ((e as { code?: string }).code === "P2002") {
      return { error: "Ce numéro de téléphone est déjà utilisé." };
    }
    return { error: "Échec de la mise à jour des coordonnées." };
  }
  return { error: null };
}
