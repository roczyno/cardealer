import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CLI = fileURLToPath(new URL("../cli.ts", import.meta.url));

function runCli(args: string[]) {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.GITHUB_STEP_SUMMARY;
  const result = spawnSync(process.execPath, [CLI, ...args], { env, encoding: "utf8" });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

const outDir = () => join(mkdtempSync(join(tmpdir(), "cardealer-evals-")), "report");

describe("evals command", () => {
  it("refuses to run without an API key, says why, and writes nothing", () => {
    const out = outDir();
    const result = runCli(["--out", out]);

    expect(result.code).toBe(2);
    expect(result.stderr).toContain("ANTHROPIC_API_KEY is not set");
    expect(result.stderr).toContain("--dry-run oracle");
    expect(existsSync(out)).toBe(false);
  });

  it("dry-runs every suite offline with the oracle, writes a scored report, and passes", () => {
    const out = outDir();
    const result = runCli(["--dry-run", "oracle", "--out", out]);

    expect(result.code).toBe(0);
    const markdown = readFileSync(join(out, "report.md"), "utf8");
    expect(markdown).toContain("# AI evaluation report: PASS");
    expect(markdown).toContain("DRY RUN (oracle)");
    for (const suite of ["listing-assistant", "natural-language-search", "price-guidance", "ask-about-car"]) {
      expect(markdown).toContain(`## ${suite}: pass`);
    }
    const report = JSON.parse(readFileSync(join(out, "report.json"), "utf8"));
    expect(report).toMatchObject({ mode: "dry-run-oracle", verdict: "pass", errors: [] });
    expect(result.stdout).toContain("# AI evaluation report: PASS");
  });

  it("exits 1 when a suite falls below its thresholds (the null baseline)", () => {
    const out = outDir();
    const result = runCli(["--dry-run", "null", "--suite", "ask-about-car", "--out", out]);

    expect(result.code).toBe(1);
    expect(readFileSync(join(out, "report.md"), "utf8")).toContain("## ask-about-car: **FAIL**");
  });

  it("rejects an unknown suite", () => {
    const result = runCli(["--dry-run", "oracle", "--suite", "nope"]);

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Unknown suite "nope"');
  });
});
