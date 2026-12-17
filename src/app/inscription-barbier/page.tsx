"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Mail, MapPin, Phone, RefreshCw, Store, User } from "lucide-react";

import { LogoWithName } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { signupUser } from "@/server/users";
import { isValidEmail } from "@/lib/email";
import { personNameError, salonNameError } from "@/lib/name";
import {
  readPendingOtp,
  savePendingOtp,
  type SignupInput,
} from "@/lib/auth-flow";
import type { Governorate } from "../../../generated/prisma";

// value doubles as the Governorate enum value in the DB.
// All 24 Tunisian governorates — values match the Governorate enum in the DB.
const cities = [
  { value: "TUNIS", label: "Tunis" },
  { value: "ARIANA", label: "Ariana" },
  { value: "BEN_AROUS", label: "Ben Arous" },
  { value: "MANOUBA", label: "Manouba" },
  { value: "NABEUL", label: "Nabeul" },
  { value: "ZAGHOUAN", label: "Zaghouan" },
  { value: "BIZERTE", label: "Bizerte" },
  { value: "BEJA", label: "Béja" },
  { value: "JENDOUBA", label: "Jendouba" },
  { value: "KEF", label: "Le Kef" },
  { value: "SILIANA", label: "Siliana" },
  { value: "SOUSSE", label: "Sousse" },
  { value: "MONASTIR", label: "Monastir" },
  { value: "MAHDIA", label: "Mahdia" },
  { value: "SFAX", label: "Sfax" },
  { value: "KAIROUAN", label: "Kairouan" },
  { value: "KASSERINE", label: "Kasserine" },
  { value: "SIDI_BOUZID", label: "Sidi Bouzid" },
  { value: "GABES", label: "Gabès" },
  { value: "MEDENINE", label: "Médenine" },
  { value: "TATAOUINE", label: "Tataouine" },
  { value: "GAFSA", label: "Gafsa" },
  { value: "TOZEUR", label: "Tozeur" },
  { value: "KEBILI", label: "Kébili" },
] as const;

// Client-side mirror of the server zod schema — validated per field on blur.
const validators: Record<string, (v: string) => string | null> = {
  salon_name: salonNameError,
  manager_name: personNameError,
  city: (v) => (v ? null : "Choisissez votre ville."),
  phone: (v) =>
    /^\d{8}$/.test(v.trim()) ? null : "Le numéro doit contenir 8 chiffres.",
  email: (v) => (isValidEmail(v) ? null : "Adresse e-mail invalide."),
};

export default function InscriptionBarbierPage() {
  const router = useRouter();
  const [submitting, startSubmit] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [cityChosen, setCityChosen] = useState(false);
  // Guest barber: joins an existing salon, whose owner validates the account
  // later. Name + phone only, no shop of their own.
  const [guest, setGuest] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | null>>(
    {},
  );
  // Back from /verification ("Modifier le numéro"): refill the form.
  const [saved, setSaved] = useState<SignupInput | null>(null);
  useEffect(() => {
    const p = readPendingOtp();
    if (p?.kind === "signup" && p.input.role !== "client") {
      setSaved(p.input);
      setGuest(p.input.role === "guest");
    }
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
      Object.entries(validators)
        .filter(
          ([name]) => !guest || name === "manager_name" || name === "phone",
        )
        .map(([name, check]) => [name, check(field(name))]),
    );
    setFieldErrors(errors);
    if (Object.values(errors).some(Boolean)) return;
    const input: SignupInput = guest
      ? { role: "guest", name: field("manager_name"), phone: field("phone") }
      : {
          role: "barbier",
          name: field("manager_name"),
          phone: field("phone"),
          email: field("email"),
          businessName: field("salon_name"),
          governorate: field("city") as Governorate,
          address: field("address").trim() || undefined,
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
    <div className="bg-background relative flex min-h-screen flex-col items-center justify-start overflow-hidden pb-10">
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
      {/* Header Section */}
      <header className="bg-background/80 fixed top-0 z-50 w-full backdrop-blur-md">
        <div className="px-container-margin mx-auto flex h-16 w-full max-w-7xl items-center justify-between">
          <LogoWithName size="sm" />
          <Link
            className="font-label-md text-label-md text-on-surface-variant hover:text-primary transition-colors"
            href="/connexion"
          >
            Connexion
          </Link>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="px-container-margin z-10 mx-auto mt-24 w-full max-w-lg">
        {/* Welcome Hero */}
        <div className="mb-section-gap text-center">
          <h1 className="font-headline-lg-mobile text-headline-lg-mobile md:font-headline-lg md:text-headline-lg text-on-background mb-stack-sm">
            {guest ? "Rejoignez votre salon" : "Devenez partenaire"}
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mx-auto max-w-xs">
            {guest
              ? "Créez votre compte, puis le propriétaire du salon vous ajoute à son équipe avec le code SMS que vous recevrez."
              : "Rejoignez l'élite des barbiers en Tunisie et gérez votre salon avec précision."}
          </p>
        </div>

        <div className="mb-stack-md grid grid-cols-2 gap-2" role="group">
          {[
            { value: false, label: "Propriétaire de salon" },
            { value: true, label: "Barbier invité" },
          ].map((opt) => (
            <Button
              key={opt.label}
              type="button"
              variant={guest === opt.value ? "default" : "outline"}
              aria-pressed={guest === opt.value}
              onClick={() => {
                setGuest(opt.value);
                setFieldErrors({});
                setError(null);
              }}
              className="h-auto rounded-lg py-3"
            >
              {opt.label}
            </Button>
          ))}
        </div>

        {/* Registration Form Card */}
        <div className="glass-card p-stack-lg focus-within:border-primary/40 rounded-xl shadow-lg transition-colors">
          <form
            key={saved ? "saved" : "new"}
            className="space-y-gutter"
            onSubmit={handleSubmit}
            noValidate
          >
            {/* Salon Identity Group */}
            <div className="space-y-stack-md">
              <Label className="mb-1 block">
                {guest ? "Identité" : "Identité du Salon"}
              </Label>
              {!guest && (
                <>
                  <div className="gold-glow relative">
                    <Store className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-[20px] -translate-y-1/2" />
                    <Input
                      name="salon_name"
                      placeholder="Nom du salon"
                      defaultValue={saved?.businessName}
                      required
                      type="text"
                      aria-invalid={!!fieldErrors.salon_name}
                      onBlur={(e) =>
                        validateField("salon_name", e.target.value)
                      }
                      className="h-auto rounded-lg py-3 pl-11"
                    />
                  </div>
                  {fieldErrors.salon_name && (
                    <p
                      className="font-label-sm text-sm text-red-400"
                      role="alert"
                    >
                      {fieldErrors.salon_name}
                    </p>
                  )}
                </>
              )}
              <div className="gold-glow relative">
                <User className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-[20px] -translate-y-1/2" />
                <Input
                  name="manager_name"
                  placeholder={guest ? "Nom complet" : "Nom du responsable"}
                  defaultValue={saved?.name}
                  required
                  type="text"
                  aria-invalid={!!fieldErrors.manager_name}
                  onBlur={(e) => validateField("manager_name", e.target.value)}
                  className="h-auto rounded-lg py-3 pl-11"
                />
              </div>
              {fieldErrors.manager_name && (
                <p className="font-label-sm text-sm text-red-400" role="alert">
                  {fieldErrors.manager_name}
                </p>
              )}
            </div>

            {/* Contact & Location Group */}
            <div className="space-y-stack-md">
              <Label className="mb-1 block">
                {guest ? "Contact" : "Localisation & Contact"}
              </Label>
              {!guest && (
                <>
                  <div className="gold-glow relative">
                    <MapPin className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 z-10 size-[20px] -translate-y-1/2" />
                    <Select
                      name="city"
                      required
                      defaultValue={saved?.governorate}
                      onValueChange={(v) => {
                        setCityChosen(true);
                        validateField("city", String(v));
                      }}
                    >
                      <SelectTrigger className="h-auto w-full rounded-lg py-3 pl-11">
                        <SelectValue placeholder="Ville (Tunisie)" />
                      </SelectTrigger>
                      <SelectContent className="max-h-64 overflow-y-auto">
                        {cities.map((city) => (
                          <SelectItem key={city.value} value={city.value}>
                            {city.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {fieldErrors.city && (
                    <p
                      className="font-label-sm text-sm text-red-400"
                      role="alert"
                    >
                      {fieldErrors.city}
                    </p>
                  )}
                  {(cityChosen || saved) && (
                    <div className="gold-glow relative">
                      <MapPin className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-[20px] -translate-y-1/2" />
                      <Input
                        name="address"
                        placeholder="Adresse exacte (rue, quartier...)"
                        defaultValue={saved?.address}
                        type="text"
                        autoComplete="street-address"
                        className="h-auto rounded-lg py-3 pl-11"
                      />
                    </div>
                  )}
                </>
              )}
              <div className="gold-glow relative">
                <Phone className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-[20px] -translate-y-1/2" />
                <Input
                  name="phone"
                  placeholder="Numéro de téléphone"
                  defaultValue={saved?.phone}
                  required
                  type="tel"
                  aria-invalid={!!fieldErrors.phone}
                  onBlur={(e) => validateField("phone", e.target.value)}
                  className="h-auto rounded-lg py-3 pl-11"
                />
              </div>
              {fieldErrors.phone && (
                <p className="font-label-sm text-sm text-red-400" role="alert">
                  {fieldErrors.phone}
                </p>
              )}
              {!guest && (
                <>
                  <div className="gold-glow relative">
                    <Mail className="text-on-surface-variant pointer-events-none absolute top-1/2 left-3 size-[20px] -translate-y-1/2" />
                    <Input
                      name="email"
                      placeholder="Adresse e-mail"
                      defaultValue={saved?.email}
                      required
                      type="email"
                      autoComplete="email"
                      aria-invalid={!!fieldErrors.email}
                      onBlur={(e) => validateField("email", e.target.value)}
                      className="h-auto rounded-lg py-3 pl-11"
                    />
                  </div>
                  {fieldErrors.email && (
                    <p
                      className="font-label-sm text-sm text-red-400"
                      role="alert"
                    >
                      {fieldErrors.email}
                    </p>
                  )}
                </>
              )}
            </div>

            {error && (
              <p className="font-body-md text-sm text-red-400" role="alert">
                {error}
              </p>
            )}

            {/* Action Button */}
            <div className="pt-stack-lg">
              <Button
                className="h-auto w-full gap-2 rounded-lg py-4 font-bold shadow-[0_4px_12px_rgba(242,202,80,0.3)]"
                type="submit"
                disabled={submitting}
              >
                {submitting ? (
                  <RefreshCw className="size-4 animate-spin" />
                ) : (
                  <span className="font-label-md text-label-md tracking-widest uppercase">
                    Recevoir le code SMS
                  </span>
                )}
              </Button>
            </div>
          </form>
        </div>
      </main>

      {/* Footer Privacy */}
      <footer className="z-10 mt-auto w-full py-8 text-center">
        <p className="font-label-sm text-label-sm text-on-surface-variant/40">
          © 2026 Hajjemi. Plateforme de gestion premium pour barbiers.
        </p>
      </footer>
    </div>
  );
}
