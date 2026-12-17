import type { signupUser } from "@/server/users";

export type SignupInput = Omit<Parameters<typeof signupUser>[0], "code">;

/**
 * What the /verification page checks a code for. The page that sent the code
 * stores it here (sessionStorage, this tab only) and redirects; the server
 * re-validates everything, so nothing in it is trusted.
 */
export type PendingOtp =
  | { kind: "login-phone"; phone: string }
  | { kind: "login-email"; email: string }
  // Clerk session without the SMS cookie; phoneEnd once the code is sent.
  | { kind: "session"; phoneEnd?: string }
  | { kind: "signup"; input: SignupInput }
  // A salon owner validating a co-worker's account with the co-worker's code.
  | { kind: "salon-member"; phone: string };

const KEY = "hajjemi:otp";

export function savePendingOtp(pending: PendingOtp) {
  sessionStorage.setItem(KEY, JSON.stringify(pending));
}

export function readPendingOtp(): PendingOtp | null {
  try {
    return JSON.parse(
      sessionStorage.getItem(KEY) ?? "null",
    ) as PendingOtp | null;
  } catch {
    return null;
  }
}

export function clearPendingOtp() {
  sessionStorage.removeItem(KEY);
}

/** The code page, keeping the current ?redirect_url= for after the login. */
export function verificationUrl() {
  return `/verification${window.location.search}`;
}

// Where a freshly signed-in user lands, by role. A ?redirect_url= (set when a
// protected page bounced them here) is honoured when it's a same-site path
// the role can use: barbers only ever return to their own area or the plans
// page, everything else sends them to their dashboard.
export function landingPath(role: "client" | "barbier") {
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
