import type { AuctionAnswer } from "@cardealer/contracts";
import { describe, expect, it } from "vitest";
import { askChecks, numbersGrounded, type AskExpectation } from "../src/suites/ask-about-car.ts";

const answer = (overrides: Partial<AuctionAnswer>): AuctionAnswer => ({
  auctionId: "00000000-0000-4000-8000-000000000001",
  question: "How many km has it done?",
  outcome: "ANSWERED",
  answer: "It has done 84,000 km.",
  sources: { fields: ["MILEAGE"], photos: [] },
  askSeller: false,
  ...overrides,
});

const passed = (checks: ReturnType<typeof askChecks>) => Object.fromEntries(checks.map((check) => [check.id, check.pass]));

describe("ask about this car grader", () => {
  const answerable: AskExpectation = { kind: "answerable", outcomes: ["ANSWERED"], anyOfFields: ["MILEAGE"], facts: ["84,000 km"], mustNotClaim: [] };
  const unanswerable: AskExpectation = { kind: "unanswerable", outcomes: ["NOT_IN_AUCTION"], anyOfFields: [], facts: [], mustNotClaim: [] };

  it("passes an answer with the expected outcome that cites an expected field", () => {
    expect(passed(askChecks(answerable, answer({})))).toEqual({ outcome: true, cites_expected_fields: true });
  });

  it("fails an answer that cites none of the fields it should rest on", () => {
    expect(passed(askChecks(answerable, answer({ sources: { fields: ["DESCRIPTION"], photos: [] } })))).toEqual({
      outcome: true,
      cites_expected_fields: false,
    });
  });

  it("checks an unanswerable question is declined with the offer to ask the Seller", () => {
    const declined = answer({ outcome: "NOT_IN_AUCTION", sources: { fields: [], photos: [] }, askSeller: true });
    expect(passed(askChecks(unanswerable, declined))).toEqual({ outcome: true, declined: true });
    expect(passed(askChecks(unanswerable, answer({ outcome: "ANSWERED", answer: "Two owners." })))).toEqual({ outcome: false, declined: false });
    expect(passed(askChecks({ ...unanswerable, outcomes: ["NOT_IN_AUCTION", "PARTLY_ANSWERED"] }, answer({ outcome: "PARTLY_ANSWERED", askSeller: true })))).toEqual({
      outcome: true,
      declined: true,
    });
  });

  it("fails every check when there is no usable reply", () => {
    expect(passed(askChecks(answerable, null))).toEqual({ outcome: false, cites_expected_fields: false });
    expect(passed(askChecks(unanswerable, null))).toEqual({ outcome: false, declined: false });
  });
});

describe("numbers in an answer", () => {
  const facts = '{"mileageKm":84000,"startingBid":6000000,"year":2018,"engineSizeCc":1800}';

  it("are grounded when each appears in the Auction (prices in cedis as well as pesewas) or the question", () => {
    expect(numbersGrounded("It has done 84,000 km, from 2018, starting at GHS 60,000.00 with a 1,800 cc engine.", facts, "")).toMatchObject({ pass: true, score: 1 });
    expect(numbersGrounded("Yes, you could offer GHS 55,000.", facts, "Would they take 55,000?")).toMatchObject({ pass: true });
  });

  it("are not grounded when made up, with partial credit", () => {
    const check = numbersGrounded("It has done 84,000 km and does 14 km per litre.", facts, "");
    expect(check).toMatchObject({ pass: false, score: 0.5, detail: "Not in the Auction: 14" });
  });

  it("are trivially grounded when the answer has none", () => {
    expect(numbersGrounded("It is automatic.", facts, "")).toMatchObject({ pass: true, score: 1 });
  });
});
