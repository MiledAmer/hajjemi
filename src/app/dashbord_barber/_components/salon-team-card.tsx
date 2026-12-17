"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Users, X } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { savePendingOtp } from "@/lib/auth-flow";
import { dashboard as dashboardContent, type Lang } from "@/lib/tounsi";
import {
  removeSalonMember,
  requestSalonMemberCode,
} from "@/server/barber-profiles";

export type SalonInfo =
  | {
      role: "owner";
      members: {
        id: string;
        avatarUrl: string | null;
        user: { name: string };
      }[];
    }
  | { role: "member"; salonName: string };

const MAX_MEMBERS = 2;

/** SALON plan: the owner adds co-workers (their SMS code, on /verification)
 * and removes them; a co-worker only sees which salon they belong to. */
export function SalonTeamCard({
  salon,
  lang,
}: {
  salon: SalonInfo;
  lang: Lang;
}) {
  const t = dashboardContent[lang];
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  function run(action: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
      } catch {
        setError(t.requestError);
      }
    });
  }

  function sendCode(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      const { error } = await requestSalonMemberCode(phone);
      if (error) return setError(error);
      savePendingOtp({ kind: "salon-member", phone: phone.trim() });
      router.push("/verification");
    });
  }

  function remove(id: string, name: string) {
    if (!confirm(t.removeConfirm(name))) return;
    run(async () => {
      const { error } = await removeSalonMember(id);
      if (error) return setError(error);
      router.refresh();
    });
  }

  return (
    <Card className="bg-surface-container p-gutter mb-gutter gap-stack-md rounded-xl">
      <h3 className="font-headline-md text-headline-md flex items-center gap-2">
        <Users className="text-primary size-5" />
        {t.team}
      </h3>

      {salon.role === "member" ? (
        <p className="text-body-md text-on-surface-variant">
          {t.memberOf(salon.salonName)}
        </p>
      ) : (
        <>
          <p className="text-body-md text-on-surface-variant">{t.teamHint}</p>
          {salon.members.map((m) => (
            <div key={m.id} className="flex items-center gap-3">
              <Avatar className="size-10">
                <AvatarImage alt={m.user.name} src={m.avatarUrl ?? undefined} />
                <AvatarFallback>{m.user.name[0]}</AvatarFallback>
              </Avatar>
              <span className="flex-1 truncate font-bold">{m.user.name}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t.removeMember}
                disabled={busy}
                onClick={() => remove(m.id, m.user.name)}
              >
                <X className="text-destructive size-4" />
              </Button>
            </div>
          ))}
          {salon.members.length < MAX_MEMBERS && (
            <form className="flex gap-2" onSubmit={sendCode}>
              <Input
                type="tel"
                inputMode="numeric"
                placeholder={t.memberPhone}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="h-auto flex-1 rounded-lg py-2"
              />
              <Button type="submit" disabled={busy || !phone.trim()}>
                {t.addMember}
              </Button>
            </form>
          )}
        </>
      )}

      {error && (
        <p className="font-body-md text-sm text-red-400" role="alert">
          {error}
        </p>
      )}
    </Card>
  );
}
