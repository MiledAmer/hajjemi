"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { z } from "zod";
import { env } from "@/env";
import { salonNameSchema } from "@/lib/name";
import { db } from "@/server/db";
import { deleteObject, keyFromUrl } from "@/server/r2";
import { getSessionBarberProfile } from "@/server/session";
import { uniqueSlug } from "@/server/slug";
import { codeRequestLimit, sendOtp, validateOtp } from "@/server/sms";

const updateBarberProfileSchema = z.object({
  businessName: salonNameSchema,
  bio: z.string().trim().max(500, "500 caractères maximum."),
  address: z.string().trim().max(200, "200 caractères maximum."),
  avatarUrl: z.string().url().max(500).nullable(),
});

/// Updates the signed-in barber's own profile (never someone else's, never
/// the plan — that only changes through a verified payment).
export async function updateBarberProfile(
  input: z.infer<typeof updateBarberProfileSchema>,
): Promise<{ error: string | null }> {
  const parsed = updateBarberProfileSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Formulaire invalide." };
  }
  const data = parsed.data;

  const profile = await getSessionBarberProfile();
  if (!profile) return { error: "Non connecté." };

  // The avatar must be one of this barber's own uploads (or unchanged).
  if (
    data.avatarUrl &&
    data.avatarUrl !== profile.avatarUrl &&
    !data.avatarUrl.startsWith(`${env.R2_PUBLIC_URL}/avatars/${profile.id}/`)
  ) {
    return { error: "Photo invalide." };
  }

  // The shop's name and address belong to the salon owner: a co-worker
  // can't change them, and the owner's change carries over to the team.
  const shop = profile.salonOwnerId
    ? {}
    : { businessName: data.businessName, address: data.address || null };
  try {
    await db.$transaction([
      db.barberProfile.update({
        where: { id: profile.id },
        data: { ...shop, bio: data.bio || null, avatarUrl: data.avatarUrl },
      }),
      db.barberProfile.updateMany({
        where: { salonOwnerId: profile.id },
        data: shop,
      }),
    ]);
  } catch (e) {
    console.error("updateBarberProfile error:", e);
    return { error: "Échec de l'enregistrement du profil." };
  }

  const old = profile.avatarUrl;
  if (
    old &&
    old !== data.avatarUrl &&
    old.startsWith(`${env.R2_PUBLIC_URL}/`)
  ) {
    // Best-effort: the DB is already the source of truth for the current
    // avatar, so a failed delete just leaves an orphaned R2 object.
    await deleteObject(keyFromUrl(old)).catch(() => undefined);
  }
  return { error: null };
}

/// Most co-workers a SALON-plan owner can add (the plan is "up to 3 users").
const SALON_MAX_MEMBERS = 2;

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\d{8}$/, "Le numéro doit contenir 8 chiffres.");
const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Le code contient 6 chiffres.");

/// Checks shared by both steps: the caller owns a SALON shop with room left,
/// and the phone belongs to a guest barber account (signed up as "Barbier
/// invité"), not yet in any salon.
async function checkNewMember(phoneInput: string) {
  const phone = phoneSchema.safeParse(phoneInput);
  if (!phone.success) return { error: "Le numéro doit contenir 8 chiffres." };
  const owner = await getSessionBarberProfile();
  if (!owner) return { error: "Non connecté." };
  if (owner.planType !== "SALON" || owner.salonOwnerId) {
    return { error: "Réservé au propriétaire d'un salon (offre Salon)." };
  }
  const [member, count] = await Promise.all([
    db.user.findUnique({
      where: { phone: phone.data },
      include: { barberProfile: true },
    }),
    db.barberProfile.count({ where: { salonOwnerId: owner.id } }),
  ]);
  if (count >= SALON_MAX_MEMBERS) {
    return { error: `Maximum ${SALON_MAX_MEMBERS} collaborateurs par salon.` };
  }
  if (!member?.clerkId || member.role === "CLIENT") {
    return {
      error:
        "Aucun barbier invité n'est lié à ce numéro. Votre collaborateur doit d'abord s'inscrire comme « Barbier invité ».",
    };
  }
  if (member.role !== "GUEST" || member.barberProfile) {
    return { error: "Ce barbier fait déjà partie d'un salon." };
  }
  return { error: null, owner, member, phone: phone.data };
}

/// Step 1: the owner enters the co-worker's phone; the code goes to the
/// co-worker, who reads it out to the owner.
export async function requestSalonMemberCode(
  phone: string,
): Promise<{ error: string | null }> {
  const check = await checkNewMember(phone);
  if (check.error !== null) return { error: check.error };
  try {
    const blocked = (await codeRequestLimit()) ?? (await sendOtp(check.phone));
    return { error: blocked };
  } catch (e) {
    console.error("requestSalonMemberCode error:", e);
    return { error: "Impossible d'envoyer le SMS. Réessayez." };
  }
}

/// Step 2: with the right code, the co-worker's guest account becomes a
/// barber (role BARBER) of the owner's shop. Shop name, place and opening hours come from
/// the owner, so no second shop appears; the co-worker never shows up in
/// search, only in the salon's barber list.
export async function addSalonMember(input: {
  phone: string;
  code: string;
}): Promise<{ error: string | null }> {
  const code = codeSchema.safeParse(input.code);
  if (!code.success) return { error: "Code incorrect ou expiré." };
  const check = await checkNewMember(input.phone);
  if (check.error !== null) return { error: check.error };
  const { owner, member } = check;
  if (!(await validateOtp(check.phone, code.data))) {
    return { error: "Code incorrect ou expiré." };
  }

  try {
    const hours = await db.barberAvailability.findMany({
      where: { barberId: owner.id },
      select: { dayOfWeek: true, startMinute: true, endMinute: true },
    });
    const slug = await uniqueSlug(member.name);
    await db.$transaction(
      async (tx) => {
        // Re-counted inside the transaction so two quick adds can't pass.
        const count = await tx.barberProfile.count({
          where: { salonOwnerId: owner.id },
        });
        if (count >= SALON_MAX_MEMBERS) throw new Error("salon full");
        await tx.user.update({
          where: { id: member.id },
          data: { role: "BARBER" },
        });
        await tx.barberProfile.create({
          data: {
            userId: member.id,
            salonOwnerId: owner.id,
            slug,
            businessName: owner.businessName,
            governorate: owner.governorate,
            address: owner.address,
            availability: { create: hours },
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
  } catch (e) {
    console.error("addSalonMember error:", e);
    return { error: "Ajout impossible pour le moment. Réessayez." };
  }
  await setClerkRole(member.clerkId!, "barbier");
  return { error: null };
}

/// The owner removes a co-worker: their account goes back to guest, free to
/// join another salon.
/// Refused while they still have upcoming bookings.
// ponytail: deleting the profile also deletes the co-worker's past
// appointments (cascade). Keep them (soft-delete flag) if history matters.
export async function removeSalonMember(
  memberId: string,
): Promise<{ error: string | null }> {
  const owner = await getSessionBarberProfile();
  if (!owner) return { error: "Non connecté." };
  const member = await db.barberProfile.findFirst({
    where: { id: String(memberId), salonOwnerId: owner.id },
    include: { user: true },
  });
  if (!member) return { error: "Ce barbier ne fait pas partie du salon." };
  const upcoming = await db.appointment.count({
    where: {
      barberId: member.id,
      status: { in: ["PENDING", "CONFIRMED"] },
      endAt: { gt: new Date() },
    },
  });
  if (upcoming > 0) {
    return {
      error:
        "Ce barbier a encore des rendez-vous à venir : annulez-les ou attendez qu'ils soient passés.",
    };
  }
  await db.$transaction([
    db.barberProfile.delete({ where: { id: member.id } }),
    db.user.update({ where: { id: member.userId }, data: { role: "GUEST" } }),
  ]);
  if (member.user.clerkId) await setClerkRole(member.user.clerkId, "guest");
  return { error: null };
}

// Role mirror read by the pages from the session token; DB stays the truth.
async function setClerkRole(clerkId: string, role: "guest" | "barbier") {
  const clerk = await clerkClient();
  await clerk.users
    .updateUserMetadata(clerkId, { publicMetadata: { role } })
    .catch((e) => console.error("setClerkRole error:", e));
}
