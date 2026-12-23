import { randomBytes } from "node:crypto";
import { z } from "zod";

const LogLevel = z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]);

const commaSeparatedOrigins = z
  .string()
  .default("")
  .transform((value) =>
    value
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url({ protocol: /^https?$/ })));

/** Every setting the API reads from the environment. Add new settings here. */
const SettingsSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(0).max(65_535),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  CORS_ORIGINS: commaSeparatedOrigins,
  LOG_LEVEL: LogLevel.default("info"),
  /** Public origin of the web app; links in emails point here. Outside production defaults to the first CORS origin. */
  WEB_APP_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** Number of reverse proxies in front of the API whose X-Forwarded-For is trusted (for client IPs). */
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  /** bcrypt cost factor. */
  PASSWORD_HASH_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  /** Resend API key; when set (outside tests) email is sent through Resend. Required in production. */
  RESEND_API_KEY: z.string().min(1).optional(),
  /** Sender of every email, e.g. "CarDealer <no-reply@example.com>". Required in production. */
  EMAIL_FROM: z.string().min(3).optional(),
  /** Turns rate limiting off. Only for end-to-end test servers, whose database outlives a run; refused in production. */
  DISABLE_RATE_LIMITS: z.stringbool().default(false),
  /**
   * Secret that signs access tokens (HS256), at least 32 characters. Required in production; elsewhere a
   * random one is generated at startup (so restarting the API ends access tokens, and the web app refreshes).
   */
  JWT_SECRET: z.string().min(32, "must be at least 32 characters").optional(),
  /** Lifetime of an access token. */
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(24 * 60 * 60).default(15 * 60),
  /** Lifetime of each refresh token; refreshing issues a new one, so a session lasts while it is used. */
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /**
   * SameSite attribute of the refresh cookie. "strict" needs the web app and the API on the same site
   * (e.g. the web host proxying /api); "none" allows a cross-site API but relies on third-party cookies.
   */
  REFRESH_COOKIE_SAME_SITE: z.enum(["strict", "lax", "none"]).default("strict"),
  /**
   * Cloudflare R2 bucket for photos (set all five, or none). Without them, outside production, photos are
   * kept in memory and served by the API itself. The bucket needs public read access at R2_PUBLIC_URL and a
   * CORS rule allowing PUT with Content-Type from the web app's origin.
   */
  R2_ACCOUNT_ID: z.string().min(1).optional(),
  R2_ACCESS_KEY_ID: z.string().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  R2_BUCKET: z.string().min(1).optional(),
  /** Public origin of the bucket (r2.dev subdomain or custom domain) where photos are viewed. */
  R2_PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * OAuth client id of the Google Cloud web client. Turns Google sign-in on: the API accepts ID tokens
   * issued to it and tells the web app to show the button. Unset (or empty) turns Google sign-in off.
   */
  GOOGLE_CLIENT_ID: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined),
  /** Shortest Auction allowed, from its start to its end. */
  AUCTION_MIN_DURATION_MINUTES: z.coerce.number().int().min(1).default(60),
  /** Longest Auction allowed, from its start to its end. */
  AUCTION_MAX_DURATION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /** How much every Bid after the first must exceed the Current Bid, in pesewas (default GHS 100). */
  MINIMUM_INCREMENT_PESEWAS: z.coerce.number().int().min(1).max(100_000_000).default(10_000),
  /** A Bid accepted this close to the end time triggers an Extension. */
  AUCTION_EXTENSION_WINDOW_MINUTES: z.coerce.number().int().min(0).max(60).default(2),
  /** How far an Extension pushes the end time back. */
  AUCTION_EXTENSION_MINUTES: z.coerce.number().int().min(1).max(60).default(2),
  /** Price of one Standard Plan purchase, in pesewas (default GHS 150). */
  PLAN_STANDARD_PRICE_PESEWAS: z.coerce.number().int().positive().default(15_000),
  /** Price of one Premium Plan purchase, in pesewas (default GHS 400). */
  PLAN_PREMIUM_PRICE_PESEWAS: z.coerce.number().int().positive().default(40_000),
  /** Days of Subscription one Standard or Premium purchase gives. */
  PLAN_DURATION_DAYS: z.coerce.number().int().min(1).max(366).default(30),
  /**
   * Paystack secret key (sk_live_... or sk_test_...): starts transactions, verifies them, and checks webhook
   * signatures. Required in production. Without it (and always in tests) a fake Paystack with its own
   * checkout page stands in, so billing can be tried locally.
   */
  PAYSTACK_SECRET_KEY: z.string().min(1).optional(),
  /** Paystack's API origin (only changed to point at a stand-in). */
  PAYSTACK_BASE_URL: z.url({ protocol: /^https?$/ }).default("https://api.paystack.co"),
  /** Anthropic API key. Without it (outside tests) AI is unavailable and the web app hides every AI feature. */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  /** Per-attempt timeout of an AI request (the SDK retries twice). */
  AI_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(900).default(120),
  /** Monthly AI spend (USD) that raises the budget alarm: an error log and an email to every Admin, once a month. */
  AI_MONTHLY_BUDGET_USD: z.coerce.number().positive().default(50),
  /** Feature flags, one per AI feature ("on"/"off"). An off feature is hidden and its routes answer 503. */
  AI_FEATURE_LISTING_ASSISTANT: z.stringbool().default(true),
  AI_FEATURE_NATURAL_LANGUAGE_SEARCH: z.stringbool().default(true),
  AI_FEATURE_PRICE_GUIDANCE: z.stringbool().default(true),
  AI_FEATURE_ASK_ABOUT_CAR: z.stringbool().default(true),
  /** Sentry project DSN for the API. Unset turns error reporting off (errors are still logged). */
  SENTRY_DSN: z.url({ protocol: /^https?$/ }).optional(),
  /** The release events are tagged with, e.g. the git commit. Defaults to RENDER_GIT_COMMIT on Render. */
  SENTRY_RELEASE: z.string().min(1).max(200).optional(),
  /** Set by Render on every deploy. */
  RENDER_GIT_COMMIT: z.string().min(1).optional(),
  /** Sentry environment, e.g. "production" or "preview". Defaults to NODE_ENV. */
  SENTRY_ENVIRONMENT: z.string().min(1).max(64).optional(),
});

const R2_SETTINGS = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL"] as const;

const ConfigSchema = SettingsSchema
  .superRefine((config, ctx) => {
    if (config.NODE_ENV === "production") {
      if (config.DISABLE_RATE_LIMITS) {
        ctx.addIssue({ code: "custom", path: ["DISABLE_RATE_LIMITS"], message: "cannot be used in production" });
      }
      for (const variable of [
        "WEB_APP_URL",
        "RESEND_API_KEY",
        "EMAIL_FROM",
        "JWT_SECRET",
        "PAYSTACK_SECRET_KEY",
        ...R2_SETTINGS,
      ] as const) {
        if (!config[variable]) ctx.addIssue({ code: "custom", path: [variable], message: "is required in production" });
      }
    } else if (R2_SETTINGS.some((variable) => config[variable])) {
      for (const variable of R2_SETTINGS) {
        if (!config[variable]) ctx.addIssue({ code: "custom", path: [variable], message: "is missing: set every R2 setting, or none" });
      }
    }
    if (config.AUCTION_MIN_DURATION_MINUTES >= config.AUCTION_MAX_DURATION_DAYS * 24 * 60) {
      ctx.addIssue({
        code: "custom",
        path: ["AUCTION_MIN_DURATION_MINUTES"],
        message: "must be shorter than AUCTION_MAX_DURATION_DAYS",
      });
    }
  })
  .transform(({ WEB_APP_URL, EMAIL_FROM, JWT_SECRET, SENTRY_DSN, SENTRY_RELEASE, RENDER_GIT_COMMIT, SENTRY_ENVIRONMENT, ...config }) => ({
    ...withR2Settings(config),
    /** Error reporting to Sentry; null when SENTRY_DSN is unset. */
    sentry: SENTRY_DSN
      ? { dsn: SENTRY_DSN, release: SENTRY_RELEASE ?? RENDER_GIT_COMMIT, environment: SENTRY_ENVIRONMENT }
      : null,
    JWT_SECRET: JWT_SECRET ?? randomBytes(32).toString("base64url"),
    WEB_APP_URL: (WEB_APP_URL ?? config.CORS_ORIGINS[0] ?? "http://localhost:5173").replace(/\/+$/, ""),
    EMAIL_FROM: EMAIL_FROM ?? "CarDealer <onboarding@resend.dev>",
  }));

export type Config = z.infer<typeof ConfigSchema>;

/** Photo storage in Cloudflare R2, built from the five R2_* settings. */
export interface R2Settings {
  /** S3 API endpoint, `https://<account id>.r2.cloudflarestorage.com`. */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Public origin of the bucket (r2.dev subdomain or custom domain), where photos are viewed. */
  publicUrl: string;
}

/**
 * Replaces the five R2_* settings with one `r2` value: the R2 settings when all of them are set, null
 * (in-memory storage, never in production) otherwise.
 */
function withR2Settings<T extends Partial<Record<(typeof R2_SETTINGS)[number], string>>>(settings: T) {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL, ...rest } = settings;
  const r2: R2Settings | null =
    R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET && R2_PUBLIC_URL
      ? {
          endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
          accessKeyId: R2_ACCESS_KEY_ID,
          secretAccessKey: R2_SECRET_ACCESS_KEY,
          bucket: R2_BUCKET,
          publicUrl: R2_PUBLIC_URL,
        }
      : null;
  return { ...rest, r2 };
}

/**
 * The settings operator commands (admin, seed) need: the database, and R2 (if set) so the seed can upload
 * the demo photos where the API serves photos from.
 */
const CliConfigSchema = SettingsSchema.pick({
  NODE_ENV: true,
  DATABASE_URL: true,
  PASSWORD_HASH_ROUNDS: true,
  R2_ACCOUNT_ID: true,
  R2_ACCESS_KEY_ID: true,
  R2_SECRET_ACCESS_KEY: true,
  R2_BUCKET: true,
  R2_PUBLIC_URL: true,
}).transform(withR2Settings);

export type CliConfig = z.infer<typeof CliConfigSchema>;

export class InvalidConfigError extends Error {
  readonly issues: Array<{ variable: string; problem: string }>;

  constructor(issues: Array<{ variable: string; problem: string }>) {
    super(
      `Invalid environment configuration:\n${issues.map((i) => `  - ${i.variable}: ${i.problem}`).join("\n")}`,
    );
    this.name = "InvalidConfigError";
    this.issues = issues;
  }
}

/** Parses the environment. Throws InvalidConfigError naming each bad variable (never its value). */
export function loadConfig(env: Record<string, string | undefined>): Config {
  return parseOrThrow(ConfigSchema, env);
}

/** Parses the environment of an operator command. Throws InvalidConfigError like `loadConfig`. */
export function loadCliConfig(env: Record<string, string | undefined>): CliConfig {
  return parseOrThrow(CliConfigSchema, env);
}

/**
 * A variable set to the empty string (`FOO=` in a .env file, or `export FOO=""` in a shell) counts as
 * unset, for every setting: optional ones fall back to their default, required ones are reported missing.
 */
function withoutEmptyValues(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== ""),
  );
}

function parseOrThrow<T extends z.ZodType>(schema: T, env: Record<string, string | undefined>): z.output<T> {
  const result = schema.safeParse(withoutEmptyValues(env));
  if (!result.success) {
    throw new InvalidConfigError(
      result.error.issues.map((issue) => ({
        variable: issue.path.join(".") || "(root)",
        problem: issue.code === "invalid_type" && issue.input === undefined ? "is required" : issue.message,
      })),
    );
  }
  return result.data;
}
