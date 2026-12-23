import type { ErrorResponse } from "@cardealer/contracts";
import createClient from "openapi-fetch";
import type { paths } from "./schema.gen";

/** Typed client generated from the OpenAPI document. Regenerate with `pnpm generate`. */
export const api = createClient<paths>({ baseUrl: import.meta.env.VITE_API_URL ?? "" });

/** An API error in the shared `{ message, code, details? }` shape, plus status and request id. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly requestId: string | null;

  constructor(status: number, body: Partial<ErrorResponse> | undefined, requestId: string | null) {
    super(body?.message ?? `Request failed with status ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.code = body?.code ?? "UNKNOWN_ERROR";
    this.details = body?.details;
    this.requestId = requestId;
  }
}

/** Returns `data`, or throws an ApiError. Use inside TanStack Query functions. */
export async function unwrap<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await call;
  if (error !== undefined || data === undefined) {
    throw new ApiError(response.status, error as Partial<ErrorResponse> | undefined, response.headers.get("x-request-id"));
  }
  return data;
}
