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
const ConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(0).max(65_535),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  CORS_ORIGINS: commaSeparatedOrigins,
  LOG_LEVEL: LogLevel.default("info"),
});

export type Config = z.infer<typeof ConfigSchema>;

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
  const result = ConfigSchema.safeParse(env);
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
