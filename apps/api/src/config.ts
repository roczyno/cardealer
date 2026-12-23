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
});

const ConfigSchema = SettingsSchema
  .superRefine((config, ctx) => {
    if (config.NODE_ENV === "production") {
      if (config.DISABLE_RATE_LIMITS) {
        ctx.addIssue({ code: "custom", path: ["DISABLE_RATE_LIMITS"], message: "cannot be used in production" });
      }
      for (const variable of ["WEB_APP_URL", "RESEND_API_KEY", "EMAIL_FROM"] as const) {
        if (!config[variable]) ctx.addIssue({ code: "custom", path: [variable], message: "is required in production" });
      }
    }
  })
  .transform(({ WEB_APP_URL, EMAIL_FROM, ...config }) => ({
    ...config,
    WEB_APP_URL: (WEB_APP_URL ?? config.CORS_ORIGINS[0] ?? "http://localhost:5173").replace(/\/+$/, ""),
    EMAIL_FROM: EMAIL_FROM ?? "CarDealer <onboarding@resend.dev>",
  }));

export type Config = z.infer<typeof ConfigSchema>;

/** The settings operator commands (admin, seed) need: they talk to the database only. */
const CliConfigSchema = SettingsSchema.pick({ NODE_ENV: true, DATABASE_URL: true, PASSWORD_HASH_ROUNDS: true });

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

function parseOrThrow<T extends z.ZodType>(schema: T, env: Record<string, string | undefined>): z.output<T> {
  const result = schema.safeParse(env);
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
