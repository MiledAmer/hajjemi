import { randomBytes } from "node:crypto";
import { db } from "@/server/db";

// Plain server module (no "use server"): not callable from the browser.

// "Salon Élégance" -> "salon-elegance"; a taken or non-Latin name gets a random
// suffix.
export async function uniqueSlug(name: string) {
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
