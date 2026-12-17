import { redirect } from "next/navigation";
import { SignOutButton } from "@clerk/nextjs";
import { LogoWithName } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  getBarberProfile,
  listAppointmentsByBarber,
  listAvailability,
  listSalonTeam,
} from "@/server/queries";
import { getSessionBarberProfile, getSessionUser } from "@/server/session";
import { AutoRefresh } from "./_components/auto-refresh";
import { DashboardClient } from "./_components/dashboard-client";
import type { SalonInfo } from "./_components/salon-team-card";

// Always live data — accept/decline and profile edits must never serve a
// build-time snapshot (this page has no dynamic API to auto-opt out with).
export const dynamic = "force-dynamic";

export default async function DashboardBarberPage() {
  // Signed-out visitors are already bounced by the middleware; anyone here
  // without a barber profile is a client (or a half-created account).
  const profile = await getSessionBarberProfile();
  if (!profile) {
    const user = await getSessionUser();
    // No verified session: the login page asks for the SMS code.
    if (!user) redirect("/connexion?redirect_url=%2Fdashbord_barber");
    if (user.role === "GUEST") return <GuestWaiting phone={user.phone} />;
    redirect("/search");
  }

  const [appointments, availability, team, salonOwner] = await Promise.all([
    listAppointmentsByBarber(profile.id),
    listAvailability(profile.id),
    profile.planType === "SALON" ? listSalonTeam(profile.id) : null,
    profile.salonOwnerId ? getBarberProfile(profile.salonOwnerId) : null,
  ]);

  // "Mon équipe" only exists for a shop on the Salon offer: the owner
  // manages it there, and their co-workers see which salon they're in.
  const salonActive = salonOwner?.planType === "SALON";
  const salon: SalonInfo | null = salonActive
    ? { role: "member", salonName: salonOwner.businessName }
    : team
      ? { role: "owner", members: team.filter((m) => m.id !== profile.id) }
      : null;
  // Co-workers share their owner's Salon offer.
  const planType = salonActive ? "SALON" : profile.planType;

  return (
    <DashboardClient
      profile={{ ...profile, planType }}
      appointments={appointments}
      availability={availability}
      salon={salon}
    />
  );
}

/** Guest barber not yet added to a salon by its owner. */
function GuestWaiting({ phone }: { phone: string | null }) {
  return (
    <div className="bg-background px-container-margin flex min-h-screen flex-col items-center justify-center">
      <LogoWithName size="lg" className="mb-section-gap" />
      <Card className="p-stack-lg gap-stack-md w-full max-w-md text-center">
        <h1 className="font-headline-md text-headline-md">
          En attente de votre salon
        </h1>
        <p className="font-body-md text-on-surface-variant">
          Donnez votre numéro{phone ? ` (${phone})` : ""} au propriétaire du
          salon. Il l&apos;ajoute depuis son espace « Mon équipe » : vous
          recevrez un code SMS, communiquez-le-lui pour valider votre compte.
        </p>
        <p className="font-body-md text-on-surface-variant">
          Une fois validé, votre agenda s&apos;ouvre automatiquement.
        </p>
        {/* ponytail: 5s polling, swap for a push/SSE channel if guests pile up */}
        <AutoRefresh ms={5_000} />
        <SignOutButton redirectUrl="/connexion">
          <Button variant="outline">Déconnexion</Button>
        </SignOutButton>
      </Card>
    </div>
  );
}
