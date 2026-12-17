"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { useAuth, useSignIn } from "@clerk/nextjs";
import { Mail, Phone, Scissors, User } from "lucide-react";

import { LogoWithName } from "@/components/logo";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  checkBarberEmail,
  getLoginState,
  requestLoginCode,
} from "@/server/auth-sms";
import { landingPath, savePendingOtp, verificationUrl } from "@/lib/auth-flow";
import { cn } from "@/lib/utils";

const LOGIN_FAILED = "Connexion impossible. Réessayez.";
const NETWORK_ERROR =
  "Impossible de contacter le serveur. Vérifiez votre connexion et réessayez.";

export default function ConnexionPage() {
  const router = useRouter();
  const { signIn } = useSignIn();
  const { isSignedIn } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // SMS is the login; email (code sent by Clerk) is the barbers' fallback
  // when they no longer have their phone.
  const [method, setMethod] = useState<"phone" | "email">("phone");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");

  // Already signed in: straight to their area, or to the code page when the
  // SMS check has expired.
  useEffect(() => {
    if (!isSignedIn) return;
    getLoginState()
      .then((state) => {
        if (state?.verified) {
          router.replace(landingPath(state.role));
        } else {
          savePendingOtp({ kind: "session" });
          router.replace(verificationUrl());
        }
      })
      .catch(() => setError(NETWORK_ERROR));
  }, [isSignedIn, router]);

  function switchMethod() {
    setMethod((m) => (m === "phone" ? "email" : "phone"));
    setError(null);
  }

  function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        if (method === "email") {
          const check = await checkBarberEmail(email);
          if (check.error) return setError(check.error);
          await signIn.reset();
          const { error } = await signIn.emailCode.sendCode({
            emailAddress: email.trim(),
          });
          if (error) return setError(LOGIN_FAILED);
          savePendingOtp({ kind: "login-email", email: email.trim() });
        } else {
          const result = await requestLoginCode(phone);
          if (result.error) return setError(result.error);
          savePendingOtp({ kind: "login-phone", phone: phone.trim() });
        }
        router.push(verificationUrl());
      } catch (err) {
        console.error("login failed:", err);
        setError(NETWORK_ERROR);
      }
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
            <LogoWithName size="lg" />
          </h1>
          <p className="font-body-md text-on-surface-variant opacity-80">
            L&apos;excellence du barbier tunisien
          </p>
        </header>

        {/* Login Form Card */}
        <Card className="p-stack-lg shadow-lg">
          <CardHeader className="px-0">
            <CardTitle className="font-headline-md text-headline-md text-on-surface">
              Connexion
            </CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            <form className="space-y-gutter" onSubmit={sendCode} noValidate>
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
                      required
                    />
                  </div>
                </div>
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
                {pending ? "Veuillez patienter..." : "Recevoir le code"}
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
          </CardContent>
        </Card>

        {/* Sign-up: a labelled divider, then two equal secondary actions —
            clearly below the primary "Se connecter" so they don't compete. */}
        <footer className="mt-stack-lg">
          <div className="text-on-surface-variant mb-stack-md flex items-center gap-3">
            <span className="bg-outline-variant/50 h-px flex-1" />
            <span className="font-body-md text-sm">Pas encore de compte ?</span>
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
      </main>

      {/* Footer Decorative Line */}
      <div className="via-primary fixed bottom-0 left-0 h-1 w-full bg-linear-to-r from-transparent to-transparent opacity-30" />
    </div>
  );
}
