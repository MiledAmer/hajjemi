import { auth } from "@clerk/nextjs/server";
import { db } from "@/server/db";
import { isPhoneVerified } from "@/server/two-factor";

// Plain server module on purpose (no "use server"): these helpers must never
// be callable from the browser as server actions.

// Clerk user id, only once the SMS second factor has been passed.
async function verifiedUserId() {
  const { userId } = await auth();
  return userId && (await isPhoneVerified(userId)) ? userId : null;
}

// DB row of the signed-in user (null when signed out or not yet synced).
export async function getSessionUser() {
  const userId = await verifiedUserId();
  if (!userId) return null;
  return db.user.findUnique({ where: { clerkId: userId } });
}

// BarberProfile of the signed-in user (null if not a barber).
export async function getSessionBarberProfile() {
  const userId = await verifiedUserId();
  if (!userId) return null;
  return db.barberProfile.findFirst({
    where: { user: { clerkId: userId } },
    include: { user: true },
  });
}
