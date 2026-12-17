import Link from "next/link";

import { cn } from "@/lib/utils";

const LOCKUP = {
  lg: { logo: "size-14", text: "text-3xl" },
  md: { logo: "size-12", text: "text-2xl" },
  sm: { logo: "size-10", text: "text-xl" },
} as const;

// Logo + "HAJJEMI" wordmark, also a link to the home page. The logo is
// deliberately the larger of the two so the lockup doesn't read as small text
// next to a tiny icon.
export function LogoWithName({
  size = "md",
  className,
}: {
  size?: keyof typeof LOCKUP;
  className?: string;
}) {
  const s = LOCKUP[size];
  return (
    <Link
      href="/"
      aria-label="Hajjemi — Accueil"
      className={cn("flex items-center gap-3", className)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo.svg"
        alt=""
        className={cn("shrink-0 rounded-[22%]", s.logo)}
      />
      <span
        className={cn(
          "text-primary font-bold tracking-tighter uppercase",
          s.text,
        )}
      >
        HAJJEMI
      </span>
    </Link>
  );
}
