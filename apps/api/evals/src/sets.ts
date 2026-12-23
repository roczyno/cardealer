import { readFileSync } from "node:fs";
import type { z } from "zod";
import type { SuiteName } from "./types.ts";

export const SETS_DIR = new URL("../sets/", import.meta.url);

/** Reads and validates `sets/<suite>.v<version>.json`. Case ids must be unique. */
export function loadSet<Schema extends z.ZodType<{ cases: Array<{ id: string }> }>>(
  suite: SuiteName,
  version: number,
  schema: Schema,
): z.output<Schema> {
  const file = new URL(`${suite}.v${version}.json`, SETS_DIR);
  const set = schema.parse(JSON.parse(readFileSync(file, "utf8")));
  const ids = set.cases.map((evalCase) => evalCase.id);
  const duplicate = ids.find((id, index) => ids.indexOf(id) !== index);
  if (duplicate) throw new Error(`${suite} v${version}: case id "${duplicate}" is used twice`);
  return set;
}
