import { randomUUID } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import type { Config } from "../../config.ts";
import type { Role } from "../../generated/prisma/client.ts";
import type { Clock } from "../../ports/clock.ts";

// Access tokens are short-lived HS256 JWTs. They name the session family (`sid`) so a request can be
// tied to its session: log out and log out everywhere take effect at once, not when the token expires.

const ISSUER = "cardealer-api";
const AUDIENCE = "cardealer";

export interface AccessTokenClaims {
  userId: string;
  role: Role;
  verified: boolean;
  sessionId: string;
}

const PayloadSchema = z.object({
  sub: z.string(),
  role: z.enum(["USER", "ADMIN"]),
  verified: z.boolean(),
  sid: z.string(),
});

export function accessTokens({ config, clock }: { config: Config; clock: Clock }) {
  const key = new TextEncoder().encode(config.JWT_SECRET);

  return {
    async issue(claims: AccessTokenClaims): Promise<{ token: string; expiresAt: Date }> {
      const issuedAt = Math.floor(clock.now().getTime() / 1000);
      const expiresAt = issuedAt + config.ACCESS_TOKEN_TTL_SECONDS;
      const token = await new SignJWT({ role: claims.role, verified: claims.verified, sid: claims.sessionId })
        .setProtectedHeader({ alg: "HS256", typ: "JWT" })
        .setSubject(claims.userId)
        // Unique per token, so two tokens issued in the same second still differ.
        .setJti(randomUUID())
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt(issuedAt)
        .setExpirationTime(expiresAt)
        .sign(key);
      return { token, expiresAt: new Date(expiresAt * 1000) };
    },

    /** The token's claims, or undefined if it is malformed, forged or expired (by the injected clock). */
    async verify(token: string): Promise<AccessTokenClaims | undefined> {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ["HS256"],
          issuer: ISSUER,
          audience: AUDIENCE,
          currentDate: clock.now(),
          requiredClaims: ["exp", "iat", "sub"],
        });
        const { sub, role, verified, sid } = PayloadSchema.parse(payload);
        return { userId: sub, role, verified, sessionId: sid };
      } catch {
        return undefined;
      }
    },
  };
}
