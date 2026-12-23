import type { ZodType } from "zod";

/** OpenAPI response object helper for a JSON body. */
export const jsonContent = (schema: ZodType, description: string) => ({
  description,
  content: { "application/json": { schema } },
});
