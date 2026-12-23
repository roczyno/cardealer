import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";

export const LivenessResponseSchema = z
  .object({ status: z.literal("ok") })
  .meta({ id: "LivenessResponse" });
export type LivenessResponse = z.infer<typeof LivenessResponseSchema>;

export const ReadinessResponseSchema = z
  .object({
    status: z.literal("ok"),
    checks: z.object({ database: z.literal("ok") }),
  })
  .meta({ id: "ReadinessResponse" });
export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;

export function registerHealthPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "get",
    path: "/api/v1/health/live",
    operationId: "getLiveness",
    tags: ["Health"],
    summary: "Liveness: the process is up",
    responses: { 200: jsonContent(LivenessResponseSchema, "The API process is running") },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/health/ready",
    operationId: "getReadiness",
    tags: ["Health"],
    summary: "Readiness: the API can serve traffic (database reachable)",
    responses: {
      200: jsonContent(ReadinessResponseSchema, "Ready to serve traffic"),
      503: jsonContent(ErrorResponseSchema, "A dependency is unavailable"),
    },
  });
}
