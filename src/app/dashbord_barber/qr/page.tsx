import { redirect } from "next/navigation";
import {
  getSessionBarberProfile,
  getSessionUser,
} from "@/server/session";
import { QrClient } from "./_components/qr-client";

export const dynamic = "force-dynamic";

export default async function BarberQrPage() {
  const profile = await getSessionBarberProfile();
  if (!profile) {
    // No verified session: the login page asks for the SMS code.
    if (!(await getSessionUser())) {
      redirect("/connexion?redirect_url=%2Fdashbord_barber");
    }
    redirect("/search");
  }

  return <QrClient barberId={profile.id} businessName={profile.businessName} />;
}
