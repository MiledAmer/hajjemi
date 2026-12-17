"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Phone, User } from "lucide-react";

import { LogoWithName } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signupUser } from "@/server/users";
import { personNameError } from "@/lib/name";
import {
  readPendingOtp,
  savePendingOtp,
  type SignupInput,
} from "@/lib/auth-flow";

// Client-side mirror of the server zod schema — validated per field on blur.
const validators: Record<string, (v: string) => string | null> = {
  fullname: personNameError,
  phone: (v) =>
    /^\d{8}$/.test(v.trim()) ? null : "Le numéro doit contenir 8 chiffres.",
};

export default function InscriptionClientPage() {
  const router = useRouter();
  const [submitting, startSubmit] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | null>>(
    {},
  );
  // Back from /verification ("Modifier le numéro"): refill the form.
  const [saved, setSaved] = useState<SignupInput | null>(null);
  useEffect(() => {
    const p = readPendingOtp();
    if (p?.kind === "signup" && p.input.role === "client") setSaved(p.input);
  }, []);

  function validateField(name: string, value: string) {
    setFieldErrors((cur) => ({ ...cur, [name]: validators[name]!(value) }));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.target as HTMLFormElement);
    const field = (name: string) => (form.get(name) as string) ?? "";
    const errors = Object.fromEntries(
      Object.entries(validators).map(([name, check]) => [
        name,
        check(field(name)),
      ]),
    );
    setFieldErrors(errors);
    if (Object.values(errors).some(Boolean)) return;
    const input: SignupInput = {
      role: "client",
      name: field("fullname"),
      phone: field("phone"),
    };
    startSubmit(async () => {
      try {
        // Validates the form and texts the code; the account is created on
        // /verification, which sends the same input back with the code.
        const result = await signupUser(input);
        if (result.error) {
          setError(result.error);
          return;
        }
        savePendingOtp({ kind: "signup", input });
        router.push("/verification");
      } catch (err) {
        console.error("signup failed:", err);
        setError(
          "Impossible de contacter le serveur. Vérifiez votre connexion et réessayez.",
        );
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
            Rejoignez l&apos;élite du grooming en Tunisie
          </p>
        </header>

        {/* Registration Form Card */}
        <Card className="p-stack-lg shadow-lg">
          <CardHeader className="px-0">
            <CardTitle className="font-headline-md text-headline-md text-on-surface">
              Créer un compte
            </CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            <form
              key={saved ? "saved" : "new"}
              className="space-y-gutter"
              onSubmit={handleSubmit}
              noValidate
            >
              {/* Full Name */}
              <div className="space-y-stack-sm">
                <Label htmlFor="fullname">Nom complet</Label>
                <div className="gold-glow relative">
                  <User className="text-outline pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                  <Input
                    id="fullname"
                    name="fullname"
                    placeholder="Ahmed Ben Salem"
                    defaultValue={saved?.name}
                    required
                    type="text"
                    aria-invalid={!!fieldErrors.fullname}
                    onBlur={(e) => validateField("fullname", e.target.value)}
                    className="h-auto rounded-lg py-3 pl-10"
                  />
                </div>
                {fieldErrors.fullname && (
                  <p
                    className="font-label-sm text-sm text-red-400"
                    role="alert"
                  >
                    {fieldErrors.fullname}
                  </p>
                )}
              </div>

              {/* Phone Number (Tunisia Context) */}
              <div className="space-y-stack-sm">
                <Label htmlFor="phone">Numéro de téléphone</Label>
                <div className="gold-glow relative">
                  <Phone className="text-outline pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                  <Input
                    id="phone"
                    name="phone"
                    placeholder="22123456"
                    defaultValue={saved?.phone}
                    required
                    type="tel"
                    aria-invalid={!!fieldErrors.phone}
                    onBlur={(e) => validateField("phone", e.target.value)}
                    className="h-auto rounded-lg py-3 pl-10"
                  />
                </div>
                {fieldErrors.phone && (
                  <p
                    className="font-label-sm text-sm text-red-400"
                    role="alert"
                  >
                    {fieldErrors.phone}
                  </p>
                )}
              </div>

              {error && (
                <p className="font-body-md text-sm text-red-400" role="alert">
                  {error}
                </p>
              )}

              {/* Action Button */}
              <Button
                className="mt-base font-headline-md text-headline-md h-auto w-full rounded-lg py-4"
                type="submit"
                disabled={submitting}
              >
                {submitting ? "Traitement..." : "Recevoir le code SMS"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Login Link */}
        <footer className="mt-stack-lg text-center">
          <p className="font-body-md text-on-surface-variant">
            Vous avez déjà un compte ?{" "}
            <Link
              className="font-label-md ml-stack-sm text-primary hover:underline"
              href="/connexion"
            >
              Se connecter
            </Link>
          </p>
        </footer>
      </main>

      {/* Footer Decorative Line */}
      <div className="via-primary fixed bottom-0 left-0 h-1 w-full bg-linear-to-r from-transparent to-transparent opacity-30" />
    </div>
  );
}
