"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { useAuth, useClerk, useSignIn } from "@clerk/nextjs";
import { Eye, EyeOff, Lock, Mail, Phone, Scissors, User } from "lucide-react";

import { Logo } from "@/components/logo";
import { OtpField } from "@/components/otp-field";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  getLoginState,
  requestPasswordReset,
  resetPassword,
  sendLoginCode,
  verifyLoginCode,
} from "@/server/auth-sms";
import { isValidEmail } from "@/lib/email";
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

const NETWORK_ERROR =
  "Impossible de contacter le serveur. Vérifiez votre connexion et réessayez.";

// Clerk errors come back in English; map the ones a login can hit to French.
function frClerkError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  switch (code) {
    case "form_identifier_not_found":
      return "Aucun compte ne correspond à cet e-mail.";
    case "form_password_incorrect":
    case "form_param_format_invalid":
      return "E-mail ou mot de passe incorrect.";
    case "form_identifier_exists":
      return "Cette adresse e-mail est déjà utilisée.";
    case "too_many_requests":
      return "Trop de tentatives. Réessayez dans un instant.";
    default:
      return "E-mail ou mot de passe incorrect.";
  }
}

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
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [emailError, setEmailError] = useState<string | null>(null);

  // Same email check as the signup pages: validated on blur.
  function validateEmail(value: string) {
    setEmailError(isValidEmail(value) ? null : "Adresse e-mail invalide.");
  }

  // Password reset by SMS: null = login form, "phone" = ask for the number,
  // "code" = enter the code and a new password.
  const [resetStep, setResetStep] = useState<null | "phone" | "code">(null);
  const [phone, setPhone] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  // Second factor: set once the password is accepted.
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

  async function passwordSignIn(address: string, secret: string) {
    // Clear any sign-in attempt left over from a previous failed submit.
    await signIn.reset();
    const { error } = await signIn.password({
      emailAddress: address,
      password: secret,
    });
    if (error) return frClerkError(error);
    if (signIn.status !== "complete") {
      return `Connexion incomplète (${signIn.status}). Réessayez.`;
    }
    const { error: finalizeError } = await signIn.finalize();
    return finalizeError ? frClerkError(finalizeError) : null;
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

  function sendResetCode(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    run(async () => {
      const result = await requestPasswordReset(phone);
      if (result.error) {
        setError(result.error);
        return;
      }
      setResetStep("code");
      setNotice("Si ce numéro a un compte, un code vient d'être envoyé.");
    });
  }

  function submitNewPassword(e: React.FormEvent) {
    e.preventDefault();
    const form = new FormData(e.target as HTMLFormElement);
    const code = ((form.get("code") as string) ?? "").trim();
    setNotice(null);
    run(async () => {
      const result = await resetPassword({
        phone,
        code,
        password: newPassword,
      });
      if (result.error !== null) {
        if (result.codeUsed) setResetStep("phone");
        setError(result.error);
        return;
      }
      signingIn.current = true;
      const failed = await passwordSignIn(result.email, newPassword);
      if (failed) {
        signingIn.current = false;
        setResetStep(null);
        setNotice("Mot de passe modifié. Connectez-vous.");
        return;
      }
      await enterApp();
    });
  }

  function openReset() {
    setError(null);
    setNotice(null);
    setNewPassword("");
    setResetStep("phone");
  }

  function backToLogin() {
    setError(null);
    setNotice(null);
    setResetStep(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidEmail(email)) {
      setEmailError("Adresse e-mail invalide.");
      return;
    }
    signingIn.current = true;
    run(async () => {
      const failed = await passwordSignIn(email, password);
      if (failed) {
        signingIn.current = false;
        setError(failed);
        return;
      }
      await startCodeStep();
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
              {codeStep
                ? "Vérification"
                : resetStep === null
                  ? "Connexion"
                  : "Réinitialiser le mot de passe"}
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
            ) : resetStep === null ? (
              <>
                <form
                  className="space-y-gutter"
                  onSubmit={handleSubmit}
                  noValidate
                >
                  {/* Email Field */}
                  <div className="space-y-stack-sm">
                    <Label htmlFor="email">Adresse e-mail</Label>
                    <div className="gold-glow relative">
                      <Mail className="text-outline pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                      <Input
                        id="email"
                        placeholder="vous@exemple.com"
                        type="email"
                        autoComplete="email"
                        aria-invalid={!!emailError}
                        className="h-auto rounded-lg py-3 pl-10"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onBlur={(e) => validateEmail(e.target.value)}
                        required
                      />
                    </div>
                    {emailError && (
                      <p
                        className="font-label-sm text-sm text-red-400"
                        role="alert"
                      >
                        {emailError}
                      </p>
                    )}
                  </div>

                  {/* Password Field */}
                  <div className="space-y-stack-sm">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="password">Mot de passe</Label>
                      <button
                        type="button"
                        onClick={openReset}
                        className="font-label-sm text-label-sm text-primary transition-opacity hover:opacity-80"
                      >
                        Mot de passe oublié ?
                      </button>
                    </div>
                    <div className="gold-glow relative">
                      <Lock className="text-outline pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                      <Input
                        id="password"
                        placeholder="••••••••"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        className="h-auto rounded-lg py-3 pr-10 pl-10"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                      <button
                        className="text-outline hover:text-primary absolute top-1/2 right-3 -translate-y-1/2 transition-colors"
                        type="button"
                        aria-label={
                          showPassword
                            ? "Masquer le mot de passe"
                            : "Afficher le mot de passe"
                        }
                        onClick={() => setShowPassword((v) => !v)}
                      >
                        {showPassword ? (
                          <EyeOff className="size-4" />
                        ) : (
                          <Eye className="size-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {notice && (
                    <p
                      className="font-body-md text-sm text-green-400"
                      role="status"
                    >
                      {notice}
                    </p>
                  )}
                  {error && (
                    <p
                      className="font-body-md text-sm text-red-400"
                      role="alert"
                    >
                      {error}
                    </p>
                  )}

                  {/* Action Button */}
                  <Button
                    className="mt-base font-headline-md text-headline-md h-auto w-full rounded-lg py-4"
                    type="submit"
                    disabled={pending}
                  >
                    {pending ? "Veuillez patienter..." : "Se connecter"}
                  </Button>
                </form>
              </>
            ) : (
              <form
                className="space-y-gutter"
                onSubmit={
                  resetStep === "phone" ? sendResetCode : submitNewPassword
                }
                noValidate
              >
                {/* Phone (step 1) */}
                <div className="space-y-stack-sm">
                  <Label htmlFor="reset-phone">Numéro de téléphone</Label>
                  <div className="gold-glow relative">
                    <Phone className="text-outline pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                    <Input
                      id="reset-phone"
                      placeholder="22123456"
                      type="tel"
                      autoComplete="tel-national"
                      className="h-auto rounded-lg py-3 pl-10"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      disabled={resetStep === "code"}
                      required
                    />
                  </div>
                </div>

                {resetStep === "code" && (
                  <>
                    <OtpField onRestart={() => setResetStep("phone")} />

                    {/* New password */}
                    <div className="space-y-stack-sm">
                      <Label htmlFor="new-password">Nouveau mot de passe</Label>
                      <div className="gold-glow relative">
                        <Lock className="text-outline pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                        <Input
                          id="new-password"
                          placeholder="••••••••"
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          className="h-auto rounded-lg py-3 pr-10 pl-10"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          minLength={8}
                          required
                        />
                        <button
                          className="text-outline hover:text-primary absolute top-1/2 right-3 -translate-y-1/2 transition-colors"
                          type="button"
                          aria-label={
                            showPassword
                              ? "Masquer le mot de passe"
                              : "Afficher le mot de passe"
                          }
                          onClick={() => setShowPassword((v) => !v)}
                        >
                          {showPassword ? (
                            <EyeOff className="size-4" />
                          ) : (
                            <Eye className="size-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </>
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
                    : resetStep === "phone"
                      ? "Envoyer le code"
                      : "Réinitialiser"}
                </Button>
                <button
                  type="button"
                  onClick={backToLogin}
                  className="font-label-sm text-label-sm text-on-surface-variant hover:text-primary w-full text-center transition-colors"
                >
                  Retour à la connexion
                </button>
              </form>
            )}
          </CardContent>
        </Card>

        {/* Sign-up: a labelled divider, then two equal secondary actions —
            clearly below the primary "Se connecter" so they don't compete. */}
        {resetStep === null && !codeStep && (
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
