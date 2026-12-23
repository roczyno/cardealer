import { describe, expect, it } from "vitest";
import { gradeSearch, type SearchExpectation } from "../src/suites/natural-language-search.ts";

const expected: SearchExpectation = {
  filters: { make: "Toyota", model: "Land Cruiser", q: "accident free one owner", bodyType: ["SUV"], region: ["GREATER_ACCRA", "ASHANTI"], priceMax: 8_000_000 },
  sort: null,
  unrecognized: ["for my wife", "under $15,000"],
};

const passed = (checks: ReturnType<typeof gradeSearch>) =>
  Object.fromEntries(checks.map((check) => [check.id, check.pass]));

describe("natural-language search grader", () => {
  it("passes an equivalent result: case, spacing, word order and list order don't matter", () => {
    const checks = gradeSearch(expected, {
      filters: { make: "toyota", model: "Land-Cruiser", q: "one owner accident free", bodyType: ["SUV"], region: ["ASHANTI", "GREATER_ACCRA"], priceMax: 8_000_000 },
      sort: null,
      unrecognized: ["$15,000", "For my wife."],
    });

    expect(checks.every((check) => check.pass)).toBe(true);
    expect(checks.find((check) => check.id === "fields_f1")?.score).toBe(1);
  });

  it("fails exact match on a wrong or extra filter, with field-level partial credit", () => {
    const checks = gradeSearch(expected, {
      filters: { make: "Toyota", model: "Land Cruiser", q: "accident free one owner", bodyType: ["SUV", "PICKUP"], region: ["GREATER_ACCRA", "ASHANTI"], priceMax: 80_000, yearMin: 2015 },
      sort: null,
      unrecognized: ["for my wife", "under $15,000"],
    });

    expect(passed(checks)).toMatchObject({ filters_exact: false, fields_f1: false, sort: true, unrecognized: true });
    const f1 = checks.find((check) => check.id === "fields_f1");
    // 4 of 7 predicted fields right, 4 of 6 expected fields found: precision 4/7, recall 4/6.
    expect(f1?.score).toBeCloseTo((2 * (4 / 7) * (4 / 6)) / (4 / 7 + 4 / 6), 5);
    expect(checks.find((check) => check.id === "filters_exact")?.detail).toMatch(/bodyType.*priceMax.*yearMin/s);
  });

  it("fails a dropped or invented 'not understood' part, and a wrong sort", () => {
    expect(passed(gradeSearch(expected, { filters: expected.filters, sort: "PRICE_ASC", unrecognized: ["for my wife"] }))).toMatchObject({
      sort: false,
      unrecognized: false,
    });
    expect(
      passed(gradeSearch(expected, { filters: expected.filters, sort: null, unrecognized: ["for my wife", "under $15,000", "reliable"] })),
    ).toMatchObject({ unrecognized: false });
  });

  it("expects nothing to be unrecognized when nothing is expected to be", () => {
    const clean: SearchExpectation = { filters: { fuelType: ["DIESEL"] }, sort: null, unrecognized: [] };
    expect(passed(gradeSearch(clean, { filters: { fuelType: ["DIESEL"] }, sort: null, unrecognized: [] }))).toMatchObject({ unrecognized: true, filters_exact: true });
    expect(passed(gradeSearch(clean, { filters: { fuelType: ["DIESEL"] }, sort: null, unrecognized: ["cars"] }))).toMatchObject({ unrecognized: false });
  });

  it("fails every check when there is no usable reply", () => {
    const checks = gradeSearch(expected, null);
    expect(checks.map((check) => check.id)).toEqual(["filters_exact", "fields_f1", "sort", "unrecognized"]);
    expect(checks.every((check) => !check.pass && (check.score ?? 0) === 0)).toBe(true);
  });
});
