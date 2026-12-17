"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

const LENGTH = 6;

// 6 masked boxes driven by one real, invisible input laid over them, so SMS
// autofill (one-time-code), paste, the numeric keyboard and FormData all keep
// working as with a plain input.
export function OtpInput({
  id,
  name,
  value,
  onChange,
  autoFocus,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, LENGTH - 1);

  return (
    <div className="relative flex justify-between gap-2">
      {Array.from({ length: LENGTH }, (_, i) => (
        <div
          key={i}
          aria-hidden
          className={cn(
            "border-input bg-surface-container text-on-surface flex aspect-square w-full max-w-12 items-center justify-center rounded-lg border text-2xl font-bold transition-colors",
            focused && i === active && "border-primary ring-primary/40 ring-2",
          )}
        >
          {value[i] ? "*" : ""}
        </div>
      ))}
      <input
        id={id}
        name={name}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={LENGTH}
        value={value}
        onChange={(e) =>
          onChange(e.target.value.replace(/\D/g, "").slice(0, LENGTH))
        }
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus={autoFocus}
        className="absolute inset-0 bg-transparent text-transparent caret-transparent outline-none selection:bg-transparent"
      />
    </div>
  );
}
