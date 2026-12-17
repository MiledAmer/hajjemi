import { notFound, redirect } from "next/navigation";
import {
  getBarberProfile,
  listAvailability,
  listBusySlots,
  listSalonTeam,
} from "@/server/queries";
import { BarberProfileClient } from "./_components/barber-profile-client";

// Booked slots change constantly — never serve a stale snapshot.
export const dynamic = "force-dynamic";

export default async function ProfilBarberPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ b?: string }>;
}) {
  const [{ id }, { b }] = await Promise.all([params, searchParams]);
  const profile = await getBarberProfile(id);
  if (!profile) notFound();

  // A co-worker has no page of their own: show their salon, them selected.
  if (profile.salonOwnerId) {
    const owner = await getBarberProfile(profile.salonOwnerId);
    if (owner) redirect(`/barber/${owner.slug}?b=${profile.slug}`);
  }

  // A SALON-plan shop with co-workers: the client picks a barber (?b=slug)
  // before seeing a calendar, and books that barber.
  const team =
    profile.planType === "SALON" ? await listSalonTeam(profile.id) : [];
  const hasTeam = team.length > 1;
  const chosen = hasTeam ? (team.find((m) => m.slug === b) ?? null) : null;
  const calendarId = chosen?.id ?? profile.id;

  const [availability, busySlots] = await Promise.all([
    listAvailability(calendarId),
    listBusySlots(calendarId),
  ]);

  return (
    <BarberProfileClient
      // Fresh date/slot state when switching barber.
      key={calendarId}
      profile={profile}
      team={hasTeam ? team : []}
      bookingBarberId={hasTeam && !chosen ? null : calendarId}
      availability={availability}
      busySlots={busySlots}
    />
  );
}
