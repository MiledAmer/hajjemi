import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  /**
   * Specify your server-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars.
   */
  server: {
    DATABASE_URL: z.string().url(),
    DIRECT_URL: z.string().url(),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    // Cloudflare R2 (S3-compatible) — object storage for barber avatars and
    // shop photos. See CLAUDE.md.
    R2_ACCOUNT_ID: z.string().min(1),
    R2_ACCESS_KEY_ID: z.string().min(1),
    R2_SECRET_ACCESS_KEY: z.string().min(1),
    R2_BUCKET_NAME: z.string().min(1),
    // Public base URL objects are served from (R2.dev subdomain or a custom domain).
    R2_PUBLIC_URL: z.string().url(),
    // Flouci payment gateway (barber plan subscriptions). See src/server/flouci.ts.
    // Optional until we have real credentials; payments fail at runtime without them.
    FLOUCI_APP_TOKEN: z.string().min(1).optional(),
    FLOUCI_APP_SECRET: z.string().min(1).optional(),
    // textbee SMS gateway (OTP codes) — see src/server/sms.ts.
    // Optional like Flouci: sending fails at runtime without them.
    TEXTBEE_API_URL: z.string().url().optional(),
    TEXTBEE_API_KEY: z.string().min(1).optional(),
    TEXTBEE_DEVICE_ID: z.string().min(1).optional(),
    // Clerk auth (sessions; sign-in is by SMS code, see src/server/auth-sms.ts).
    CLERK_SECRET_KEY: z.string().min(1),
  },

  /**
   * Specify your client-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars. To expose them to the client, prefix them with
   * `NEXT_PUBLIC_`.
   */
  client: {
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.string().min(1),
  },

  /**
   * You can't destruct `process.env` as a regular object in the Next.js edge runtimes (e.g.
   * middlewares) or client-side so we need to destruct manually.
   */
  runtimeEnv: {
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DIRECT_URL,
    NODE_ENV: process.env.NODE_ENV,
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
    R2_PUBLIC_URL: process.env.R2_PUBLIC_URL,
    FLOUCI_APP_TOKEN: process.env.FLOUCI_APP_TOKEN,
    FLOUCI_APP_SECRET: process.env.FLOUCI_APP_SECRET,
    TEXTBEE_API_URL: process.env.TEXTBEE_API_URL,
    TEXTBEE_API_KEY: process.env.TEXTBEE_API_KEY,
    TEXTBEE_DEVICE_ID: process.env.TEXTBEE_DEVICE_ID,
    CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  },
  /**
   * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially
   * useful for Docker builds.
   */
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  /**
   * Makes it so that empty strings are treated as undefined. `SOME_VAR: z.string()` and
   * `SOME_VAR=''` will throw an error.
   */
  emptyStringAsUndefined: true,
});
