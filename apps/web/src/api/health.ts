import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "./client";

export const healthKeys = {
  readiness: ["health", "readiness"] as const,
};

/** Whether the API (and its database) can serve traffic. */
export function useApiReadiness() {
  return useQuery({
    queryKey: healthKeys.readiness,
    queryFn: () => unwrap(api.GET("/api/v1/health/ready")),
    retry: false,
    refetchInterval: 30_000,
  });
}
