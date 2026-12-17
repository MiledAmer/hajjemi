"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { useClerk, useSignIn } from "@clerk/nextjs";

import { LogoWithName } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  checkBarberEmail,
  confirmEmailLogin,
  getLoginState,
  requestLoginCode,
  sendLoginCode,
  verifyLoginCode,
  verifyPhoneLogin,
} from "@/server/auth-sms";
import {
  addSalonMember,
  requestSalonMemberCode,
} from "@/server/barber-profiles";
import { signupUser } from "@/server/users";
import {
  clearPendingOtp,
  landingPath,
  readPendingOtp,
  savePendingOtp,
  type PendingOtp,
} from "@/lib/auth-flow";

const LOGIN_FAILED = "Connexion impossible. Réessayez.";
const BAD_CODE = "Code incorrect ou expiré.";
const ACCOUNT_CREATED =
  "Compte créé — connectez-vous depuis la page de connexion.";
const NETWORK_ERROR =
  "Impossible de contacter le serveur. Vérifiez votre connexion et réessayez.";

function sentTo(p: PendingOtp) {
  switch (p.kind) {
    case "login-phone":
      return `Code envoyé par SMS au ${p.phone}.`;
    case "signup":
      return `Code envoyé par SMS au ${p.input.phone}.`;
    case "login-email":
      return `Code envoyé à ${p.email}.`;
    case "salon-member":
      return `Code envoyé par SMS au ${p.phone} : demandez-le à votre collaborateur.`;
    case "session":
      return p.phoneEnd
        ? `Code envoyé au numéro se terminant par ${p.phoneEnd}.`
        : null;
  }
}

/** The one code step of every auth flow: login (SMS or barber email), expired
 * SMS session, and client/barber sign-up. See lib/auth-flow.ts. */
export default function VerificationPage() {
  const router = useRouter();
  const { signIn } = useSignIn();
  const { signOut } = useClerk();
  const [pending, setPending] = useState<PendingOtp | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const started = useRef(false);

  function run(action: () => Promise<string | null>) {
    setError(null);
    startTransition(async () => {
      try {
        const failed = await action();
        if (failed) setError(failed);
      } catch (err) {
        console.error("verification failed:", err);
        setError(NETWORK_ERROR);
      }
    });
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const p = readPendingOtp();
    if (!p) {
      router.replace("/connexion");
      return;
    }
    setPending(p);
    setNotice(sentTo(p));
    // The expired-session code is sent from here (not again on reload).
    if (p.kind === "session" && !p.phoneEnd) run(() => resend(p));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  async function ticketSignIn(ticket: string) {
    await signIn.reset();
    const { error } = await signIn.ticket({ ticket });
    if (error || signIn.status !== "complete") return false;
    const { error: finalizeError } = await signIn.finalize();
    return !finalizeError;
  }

  async function resend(p: PendingOtp): Promise<string | null> {
    setNotice(null);
    switch (p.kind) {
      case "login-phone": {
        const { error } = await requestLoginCode(p.phone);
        if (error) return error;
        break;
      }
      case "signup": {
        const { error } = await signupUser(p.input);
        if (error) return error;
        break;
      }
      case "salon-member": {
        const { error } = await requestSalonMemberCode(p.phone);
        if (error) return error;
        break;
      }
      case "login-email": {
        const check = await checkBarberEmail(p.email);
        if (check.error) return check.error;
        await signIn.reset();
        const { error } = await signIn.emailCode.sendCode({
          emailAddress: p.email,
        });
        if (error) return LOGIN_FAILED;
        break;
      }
      case "session": {
        const result = await sendLoginCode();
        if (result.error) return result.error;
        const next = { kind: "session" as const, phoneEnd: result.phoneEnd };
        savePendingOtp(next);
        setPending(next);
        setNotice(sentTo(next));
        return null;
      }
    }
    setNotice("Nouveau code envoyé.");
    return null;
  }

  async function verify(p: PendingOtp, code: string): Promise<string | null> {
    switch (p.kind) {
      case "login-phone": {
        const result = await verifyPhoneLogin({ phone: p.phone, code });
        if (result.error !== null) return result.error;
        if (!(await ticketSignIn(result.ticket))) return LOGIN_FAILED;
        break;
      }
      case "signup": {
        const result = await signupUser({ ...p.input, code });
        if (result.error) return result.error;
        if (!result.ticket || !(await ticketSignIn(result.ticket))) {
          return ACCOUNT_CREATED;
        }
        break;
      }
      case "session": {
        const { error } = await verifyLoginCode(code);
        if (error) return error;
        break;
      }
      case "salon-member": {
        const { error } = await addSalonMember({ phone: p.phone, code });
        if (error) return error;
        break;
      }
      case "login-email": {
        const { error } = await signIn.emailCode.verifyCode({ code });
        if (error || signIn.status !== "complete") return BAD_CODE;
        const { error: finalizeError } = await signIn.finalize();
        if (finalizeError) return LOGIN_FAILED;
        const confirmed = await confirmEmailLogin();
        if (confirmed.error) {
          // Stay on this page so the message stays visible.
          await signOut({
            redirectUrl: window.location.pathname + window.location.search,
          });
          return confirmed.error;
        }
        break;
      }
    }
    clearPendingOtp();
    const state = await getLoginState();
    router.push(landingPath(state?.role ?? "client"));
    return null;
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = (
      (new FormData(e.currentTarget).get("code") as string) ?? ""
    ).trim();
    if (!pending) return;
    if (!/^\d{6}$/.test(code)) {
      setError("Le code contient 6 chiffres.");
      return;
    }
    run(() => verify(pending, code));
  }

  function back() {
    if (pending?.kind === "session") {
      run(async () => {
        clearPendingOtp();
        await signOut({ redirectUrl: "/connexion" });
        return null;
      });
    } else if (pending?.kind === "salon-member") {
      router.push("/dashbord_barber");
    } else if (pending?.kind === "signup") {
      // The sign-up form refills itself from the pending entry.
      router.push(
        pending.input.role === "client"
          ? "/inscription-client"
          : "/inscription-barbier",
      );
    } else {
      router.push(`/connexion${window.location.search}`);
    }
  }

  const isEmail = pending?.kind === "login-email";

  return (
    <div className="bg-background relative flex min-h-screen flex-col items-center justify-center overflow-hidden">
      <main className="px-container-margin py-stack-lg z-10 w-full max-w-md">
        <header className="mb-section-gap flex flex-col items-center text-center">
          <h1 className="mb-gutter">
            <LogoWithName size="lg" />
          </h1>
        </header>

        <Card className="p-stack-lg shadow-lg">
          <CardHeader className="px-0">
            <CardTitle className="font-headline-md text-headline-md text-on-surface">
              Vérification
            </CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            <form className="space-y-gutter" onSubmit={submit} noValidate>
              {notice && (
                <p
                  className="font-body-md text-sm text-green-400"
                  role="status"
                >
                  {notice}
                </p>
              )}
              <div className="space-y-stack-sm">
                <Label htmlFor="code">
                  {isEmail ? "Code reçu par e-mail" : "Code reçu par SMS"}
                </Label>
                <Input
                  id="code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  autoFocus
                  className="h-auto rounded-lg py-3"
                />
                <button
                  type="button"
                  disabled={busy || !pending}
                  onClick={() => pending && run(() => resend(pending))}
                  className="font-label-sm text-label-sm text-primary hover:underline"
                >
                  Renvoyer le code
                </button>
              </div>
              {error && (
                <p className="font-body-md text-sm text-red-400" role="alert">
                  {error}
                </p>
              )}
              <Button
                className="mt-base font-headline-md text-headline-md h-auto w-full rounded-lg py-4"
                type="submit"
                disabled={busy || !pending}
              >
                {busy ? "Veuillez patienter..." : "Vérifier"}
              </Button>
              <button
                type="button"
                onClick={back}
                className="font-label-sm text-label-sm text-on-surface-variant hover:text-primary w-full text-center transition-colors"
              >
                {pending?.kind === "session"
                  ? "Retour à la connexion"
                  : isEmail
                    ? "Modifier l'adresse e-mail"
                    : "Modifier le numéro"}
              </button>
            </form>
          </CardContent>
        </Card>
      </main>

      <div className="via-primary fixed bottom-0 left-0 h-1 w-full bg-linear-to-r from-transparent to-transparent opacity-30" />
    </div>
  );
}
