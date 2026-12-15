"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { useAuth, useClerk, useSignIn } from "@clerk/nextjs";
import { Mail, Phone, Scissors, User } from "lucide-react";

import { Logo } from "@/components/logo";
import { OtpField } from "@/components/otp-field";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  confirmEmailLogin,
  getLoginState,
  requestLoginCode,
  sendLoginCode,
  verifyLoginCode,
  verifyPhoneLogin,
} from "@/server/auth-sms";
import { cn } from "@/lib/utils";

// Where a freshly signed-in user lands, by role. A ?redirect_url= (set when a
// protected page bounced them here) is honoured when it's a same-site path
// the role can use: barbers only ever return to their own area or the plans
// page, everything else sends them to their dashboard.
function landingPath(role: "client" | "barbier") {
  const home = role === "barbier" ? "/dashbord_barber" : "/search";
  const redirectUrl = new URLSearchParams(window.location.search).get(
    "redirect_url",
  );
  if (!redirectUrl) return home;
  try {
    const url = new URL(redirectUrl, window.location.origin);
    if (url.origin !== window.location.origin) return home;
    const path = url.pathname + url.search + url.hash;
    if (
      role === "barbier" &&
      !url.pathname.startsWith("/dashbord_barber") &&
      !url.pathname.startsWith("/plans")
    ) {
      return home;
    }
    return path;
  } catch {
    return home;
  }
}

const LOGIN_FAILED = "Connexion impossible. Réessayez.";
const BAD_CODE = "Code incorrect ou expiré.";
const NETWORK_ERROR =
  "Impossible de contacter le serveur. Vérifiez votre connexion et réessayez.";

export default function ConnexionPage() {
  const router = useRouter();
  const { signIn } = useSignIn();
  const { isSignedIn } = useAuth();
  const { signOut } = useClerk();

  // Already signed in when landing here — no reason to see the login form.
  // The ref keeps this from clobbering the redirect that handleSubmit
  // performs right after a login made on this page.
  const signingIn = useRef(false);
  useEffect(() => {
    if (!isSignedIn || signingIn.current) return;
    signingIn.current = true;
    getLoginState()
      .then((state) => {
        if (state?.verified) router.replace(landingPath(state.role));
        else startTransition(startCodeStep);
      })
      .catch(() => setError(NETWORK_ERROR));
  }, [isSignedIn, router]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // SMS is the login; email (code sent by Clerk) is the barbers' fallback
  // when they no longer have their phone.
  const [method, setMethod] = useState<"phone" | "email">("phone");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  // false = ask for the number / address, true = enter the code.
  const [codeSent, setCodeSent] = useState(false);
  // Code step for a Clerk session that has not passed the SMS check yet.
  const [codeStep, setCodeStep] = useState(false);

  async function startCodeStep() {
    setError(null);
    setNotice(null);
    const result = await sendLoginCode();
    setCodeStep(true);
    if (result.error) setError(result.error);
    else
      setNotice(`Code envoyé au numéro se terminant par ${result.phoneEnd}.`);
  }

  // Sends the signed-in, SMS-verified user to their area.
  async function enterApp() {
    const state = await getLoginState();
    router.push(landingPath(state?.role ?? "client"));
  }

  async function ticketSignIn(ticket: string) {
    await signIn.reset();
    const { error } = await signIn.ticket({ ticket });
    if (error || signIn.status !== "complete") return LOGIN_FAILED;
    const { error: finalizeError } = await signIn.finalize();
    return finalizeError ? LOGIN_FAILED : null;
  }

  function run(action: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
      } catch (err) {
        console.error("login failed:", err);
        setError(NETWORK_ERROR);
      }
    });
  }

  function submitLoginCode(e: React.FormEvent) {
    e.preventDefault();
    const form = new FormData(e.target as HTMLFormElement);
    const code = ((form.get("code") as string) ?? "").trim();
    run(async () => {
      const result = await verifyLoginCode(code);
      if (result.error) setError(result.error);
      else await enterApp();
    });
  }

  function cancelCodeStep() {
    run(async () => {
      await signOut({ redirectUrl: "/connexion" });
      signingIn.current = false;
      setCodeStep(false);
      setNotice(null);
    });
  }

  function switchMethod() {
    setMethod((m) => (m === "phone" ? "email" : "phone"));
    setCodeSent(false);
    setError(null);
    setNotice(null);
  }

  function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    run(async () => {
      if (method === "email") {
        await signIn.reset();
        const { error } = await signIn.emailCode.sendCode({
          emailAddress: email.trim(),
        });
        // An unknown address gets the same answer, as for phone numbers.
        if (error && error.code !== "form_identifier_not_found") {
          setError(LOGIN_FAILED);
          return;
        }
        setCodeSent(true);
        setNotice("Si cette adresse a un compte, un code vient d'être envoyé.");
        return;
      }
      const result = await requestLoginCode(phone);
      if (result.error) {
        setError(result.error);
        return;
      }
      setCodeSent(true);
      setNotice("Si ce numéro a un compte, un code vient d'être envoyé.");
    });
  }

  function submitCode(e: React.FormEvent) {
    e.preventDefault();
    const form = new FormData(e.target as HTMLFormElement);
    const code = ((form.get("code") as string) ?? "").trim();
    setNotice(null);
    run(async () => {
      if (method === "email") {
        signingIn.current = true;
        const { error } = await signIn.emailCode.verifyCode({ code });
        if (error || signIn.status !== "complete") {
          signingIn.current = false;
          setError(BAD_CODE);
          return;
        }
        const { error: finalizeError } = await signIn.finalize();
        const confirmed = finalizeError
          ? { error: LOGIN_FAILED }
          : await confirmEmailLogin();
        if (confirmed.error) {
          if (!finalizeError) await signOut({ redirectUrl: "/connexion" });
          signingIn.current = false;
          setCodeSent(false);
          setError(confirmed.error);
          return;
        }
        await enterApp();
        return;
      }
      const result = await verifyPhoneLogin({ phone, code });
      if (result.error !== null) {
        setError(result.error);
        return;
      }
      signingIn.current = true;
      const failed = await ticketSignIn(result.ticket);
      if (failed) {
        signingIn.current = false;
        setError(failed);
        return;
      }
      await enterApp();
    });
  }

  return (
    <div className="bg-background relative flex min-h-screen flex-col items-center justify-center overflow-hidden">
      {/* Background Decorative Element */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-10">
        <div
          className="h-full w-full bg-cover bg-center brightness-50 grayscale"
          style={{
            backgroundImage:
              "url('https://lh3.googleusercontent.com/aida-public/AB6AXuDnt5CUbxq6udtmVCPLY81vJawCTf4XNJHWxZJ4qgVbZr1Ju1vNA-sNgCyq47HvHqv49JuKXjm6Nrf-F9hDyzI8Rzq5FrYC3Bk8OG9Dxiw3BtwkmBLNeASGNEjZt-0W8o_4ySkMe41bT2HLtbNHseWJZwokMNXvWLyILd0QhT6J2yL6TOC5XVuqNegS_wtR_bEiHgArxO_Y2RPAaepUQJUPlkYUueOStQJBSL_7BdaQFQnnmI4C3EQANoSNKByYmugd4vl_psEhSs62')",
          }}
        />
      </div>

      <main className="px-container-margin py-stack-lg z-10 w-full max-w-md">
        {/* Header Branding */}
        <header className="mb-section-gap flex flex-col items-center text-center">
          <h1 className="mb-gutter">
            <Logo className="size-24" />
          </h1>
          <p className="font-body-md text-on-surface-variant opacity-80">
            L&apos;excellence du barbier tunisien
          </p>
        </header>

        {/* Login Form Card */}
        <Card className="p-stack-lg shadow-lg">
          <CardHeader className="px-0">
            <CardTitle className="font-headline-md text-headline-md text-on-surface">
              {codeStep ? "Vérification" : "Connexion"}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            {codeStep ? (
              <form
                className="space-y-gutter"
                onSubmit={submitLoginCode}
                noValidate
              >
                {notice && (
                  <p
                    className="font-body-md text-sm text-green-400"
                    role="status"
                  >
                    {notice}
                  </p>
                )}
                <OtpField
                  restartLabel="Renvoyer le code"
                  onRestart={() => run(startCodeStep)}
                />
                {error && (
                  <p className="font-body-md text-sm text-red-400" role="alert">
                    {error}
                  </p>
                )}
                <Button
                  className="mt-base font-headline-md text-headline-md h-auto w-full rounded-lg py-4"
                  type="submit"
                  disabled={pending}
                >
                  {pending ? "Veuillez patienter..." : "Vérifier"}
                </Button>
                <button
                  type="button"
                  onClick={cancelCodeStep}
                  className="font-label-sm text-label-sm text-on-surface-variant hover:text-primary w-full text-center transition-colors"
                >
                  Retour à la connexion
                </button>
              </form>
            ) : (
              <form
                className="space-y-gutter"
                onSubmit={codeSent ? submitCode : sendCode}
                noValidate
              >
                {method === "phone" ? (
                  <div className="space-y-stack-sm">
                    <Label htmlFor="phone">Numéro de téléphone</Label>
                    <div className="gold-glow relative">
                      <Phone className="text-outline pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                      <Input
                        id="phone"
                        placeholder="22123456"
                        type="tel"
                        autoComplete="tel-national"
                        className="h-auto rounded-lg py-3 pl-10"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        disabled={codeSent}
                        required
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-stack-sm">
                    <Label htmlFor="email">Adresse e-mail du barbier</Label>
                    <div className="gold-glow relative">
                      <Mail className="text-outline pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                      <Input
                        id="email"
                        placeholder="vous@exemple.com"
                        type="email"
                        autoComplete="email"
                        className="h-auto rounded-lg py-3 pl-10"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        disabled={codeSent}
                        required
                      />
                    </div>
                  </div>
                )}

                {codeSent && (
                  <OtpField
                    label={
                      method === "phone"
                        ? "Code reçu par SMS"
                        : "Code reçu par e-mail"
                    }
                    restartLabel={
                      method === "phone"
                        ? "Modifier le numéro ou renvoyer le code"
                        : "Modifier l'adresse ou renvoyer le code"
                    }
                    onRestart={() => setCodeSent(false)}
                  />
                )}

                {notice && (
                  <p
                    className="font-body-md text-sm text-green-400"
                    role="status"
                  >
                    {notice}
                  </p>
                )}
                {error && (
                  <p className="font-body-md text-sm text-red-400" role="alert">
                    {error}
                  </p>
                )}

                <Button
                  className="mt-base font-headline-md text-headline-md h-auto w-full rounded-lg py-4"
                  type="submit"
                  disabled={pending}
                >
                  {pending
                    ? "Veuillez patienter..."
                    : codeSent
                      ? "Se connecter"
                      : "Recevoir le code"}
                </Button>
                <button
                  type="button"
                  onClick={switchMethod}
                  className="font-label-sm text-label-sm text-on-surface-variant hover:text-primary w-full text-center transition-colors"
                >
                  {method === "phone"
                    ? "Barbier sans accès à son téléphone ? Code par e-mail"
                    : "Se connecter par SMS"}
                </button>
              </form>
            )}
          </CardContent>
        </Card>

        {/* Sign-up: a labelled divider, then two equal secondary actions —
            clearly below the primary "Se connecter" so they don't compete. */}
        {!codeStep && (
          <footer className="mt-stack-lg">
            <div className="text-on-surface-variant mb-stack-md flex items-center gap-3">
              <span className="bg-outline-variant/50 h-px flex-1" />
              <span className="font-body-md text-sm">
                Pas encore de compte ?
              </span>
              <span className="bg-outline-variant/50 h-px flex-1" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Link
                href="/inscription-client"
                className={cn(
                  buttonVariants({ variant: "outline" }),
                  "border-primary/50 text-primary hover:bg-primary/10 h-auto flex-col gap-1 rounded-lg py-3",
                )}
              >
                <User className="size-5" />
                <span className="font-label-md">Je suis client</span>
              </Link>
              <Link
                href="/inscription-barbier"
                className={cn(
                  buttonVariants({ variant: "outline" }),
                  "border-primary/50 text-primary hover:bg-primary/10 h-auto flex-col gap-1 rounded-lg py-3",
                )}
              >
                <Scissors className="size-5" />
                <span className="font-label-md">Je suis barbier</span>
              </Link>
            </div>
          </footer>
        )}
      </main>

      {/* Footer Decorative Line */}
      <div className="via-primary fixed bottom-0 left-0 h-1 w-full bg-linear-to-r from-transparent to-transparent opacity-30" />
    </div>
  );
}
