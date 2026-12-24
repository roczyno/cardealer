import { describe, expect, it } from "vitest";
import { createTestApp } from "./support/test-app.ts";

type Schema = Record<string, unknown>;

/** Every property name a request schema accepts, following $refs and composition. */
function propertyNames(schema: unknown, components: Record<string, Schema>, seen = new Set<string>()): string[] {
  if (!schema || typeof schema !== "object") return [];
  const node = schema as Schema;
  if (typeof node.$ref === "string") {
    const name = node.$ref.replace("#/components/schemas/", "");
    if (seen.has(name)) return [];
    seen.add(name);
    return propertyNames(components[name], components, seen);
  }
  const properties = (node.properties ?? {}) as Record<string, unknown>;
  const nested = [
    ...Object.values(properties),
    ...((node.allOf ?? []) as unknown[]),
    ...((node.anyOf ?? []) as unknown[]),
    ...((node.oneOf ?? []) as unknown[]),
    node.items,
    node.additionalProperties,
  ];
  return [...Object.keys(properties), ...nested.flatMap((child) => propertyNames(child, components, seen))];
}

describe("roles", () => {
  it("no documented API route accepts a role, in its body or its parameters", async () => {
    const { http } = createTestApp();
    const { body: document } = await http.get("/api/v1/openapi.json").expect(200);
    const components = (document.components?.schemas ?? {}) as Record<string, Schema>;

    const offenders: string[] = [];
    for (const [path, operations] of Object.entries(document.paths as Record<string, Record<string, Schema>>)) {
      for (const [method, operation] of Object.entries(operations)) {
        const content = (operation.requestBody as Schema | undefined)?.content as Record<string, Schema> | undefined;
        const bodyFields = Object.values(content ?? {}).flatMap(({ schema }) => propertyNames(schema, components));
        const parameters = ((operation.parameters ?? []) as Array<{ name: string }>).map(({ name }) => name);
        if ([...bodyFields, ...parameters].some((name) => /role/i.test(name))) {
          offenders.push(`${method.toUpperCase()} ${path}`);
        }
      }
    }

    // Admin rights come only from the admin command (`pnpm admin:create`).
    expect(offenders).toEqual([]);
  });

  it("signing up with a role in the body still creates a plain user", async () => {
    const { http, deps } = createTestApp();

    await http
      .post("/api/v1/auth/register")
      .send({ firstName: "Mallory", lastName: "Doe", email: "mallory@example.com", password: "mallory-pass-1", role: "ADMIN" })
      .expect(202);

    const user = await deps.db.user.findUniqueOrThrow({ where: { email: "mallory@example.com" } });
    expect(user.role).toBe("USER");
  });
});
