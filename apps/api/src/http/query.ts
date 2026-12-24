import { z } from "zod";

/** The schema inside `.optional()` / `.default()` wrappers. */
function unwrap(schema: z.ZodType): z.ZodType {
  let inner = schema;
  while (inner instanceof z.ZodOptional || inner instanceof z.ZodDefault) inner = inner.unwrap() as z.ZodType;
  return inner;
}

/**
 * Turns a query string (all strings) into input for an object schema whose fields are numbers, strings
 * booleans or lists: empty values are dropped, numbers and `true`/`false` are converted, and list fields accept the parameter
 * repeated or comma-separated. Anything else is left for the schema to reject.
 */
export function queryInput(query: unknown, schema: z.ZodObject): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries((query ?? {}) as Record<string, unknown>)) {
    const field = schema.shape[key];
    if (!field) continue;
    const inner = unwrap(field as z.ZodType);
    const values = (Array.isArray(raw) ? raw : [raw]).flatMap((value) =>
      typeof value === "string" && inner instanceof z.ZodArray ? value.split(",") : [value],
    );
    const present = values.map((value) => (typeof value === "string" ? value.trim() : value)).filter((value) => value !== "");
    if (present.length === 0) continue;
    if (inner instanceof z.ZodArray) input[key] = present;
    else if (present.length > 1) input[key] = present;
    else if (inner instanceof z.ZodNumber && typeof present[0] === "string" && /^-?\d+$/.test(present[0])) {
      input[key] = Number(present[0]);
    } else if (inner instanceof z.ZodBoolean && (present[0] === "true" || present[0] === "false")) {
      input[key] = present[0] === "true";
    } else input[key] = present[0];
  }
  return input;
}
