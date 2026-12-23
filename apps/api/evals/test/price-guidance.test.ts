import { describe, expect, it } from "vitest";
import { priceChecks } from "../src/suites/price-guidance.ts";

const range = { min: 68_000, max: 84_000 };
const guidance = (expectedGhs: number, modelGhs: number) => ({
  expectedPrice: expectedGhs * 100,
  estimate: { model: modelGhs * 100 },
});

describe("price guidance grader", () => {
  it("passes when the final expected price and the model's own estimate are in the sensible range (inclusive)", () => {
    expect(priceChecks(range, guidance(84_000, 68_000))).toEqual([
      { id: "expected_price_in_range", pass: true, detail: "GHS 84,000 in GHS 68,000 to GHS 84,000" },
      { id: "model_estimate_in_range", pass: true, detail: "GHS 68,000 in GHS 68,000 to GHS 84,000" },
    ]);
  });

  it("grades the model's estimate apart from the blend, which comparables can pull into range", () => {
    const checks = priceChecks(range, guidance(76_000, 7_500_000));
    expect(checks.map((check) => check.pass)).toEqual([true, false]);
    expect(checks[1]?.detail).toBe("GHS 7,500,000 outside GHS 68,000 to GHS 84,000");
  });

  it("fails both when there is no usable reply", () => {
    expect(priceChecks(range, null).map((check) => check.pass)).toEqual([false, false]);
  });
});
