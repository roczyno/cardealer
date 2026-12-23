import type { ErrorResponse } from "@cardealer/contracts";
import createClient from "openapi-fetch";
import { apiBaseUrl, getAccessToken, refreshSession } from "@/auth/session";
import type { paths } from "./schema.gen";

// Requests that never carry an access token, so a 401 from them is an answer, not an expired session.
const SESSIONLESS = ["/api/v1/auth/login", "/api/v1/auth/google", "/api/v1/auth/refresh"];

function withAccessToken(request: Request, token: string | null): Request {
  const authorized = new Request(request);
  if (token) authorized.headers.set("Authorization", `Bearer ${token}`);
  return authorized;
}

/**
 * Sends the access token with every request. On a 401 it refreshes the session once (shared by every
 * request that fails at the same time) and retries; if the session cannot be renewed, the 401 stands.
 */
async function fetchWithSession(request: Request): Promise<Response> {
  if (SESSIONLESS.some((path) => new URL(request.url).pathname === path)) return fetch(request);
  const retry = request.clone();
  const sentToken = getAccessToken();
  const response = await fetch(withAccessToken(request, sentToken));
  if (response.status !== 401) return response;
  // Another request may already have renewed the token while this one was in flight.
  const current = getAccessToken();
  const renewed = current !== null && current !== sentToken ? true : await refreshSession();
  return renewed ? fetch(withAccessToken(retry, getAccessToken())) : response;
}

/** Typed client generated from the OpenAPI document. Regenerate with `pnpm generate`. */
export const api = createClient<paths>({ baseUrl: apiBaseUrl, credentials: "include", fetch: fetchWithSession });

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

/** Returns `data` (undefined for a 204), or throws an ApiError. Use inside TanStack Query functions. */
export async function unwrap<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await call;
  if (error !== undefined || !response.ok) {
    throw new ApiError(response.status, error as Partial<ErrorResponse> | undefined, response.headers.get("x-request-id"));
  }
  return data as T;
}
