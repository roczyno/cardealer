# AI evaluation suites

How well each AI feature works, measured on versioned evaluation sets, with CI failing when a prompt,
model or AI code change pushes a feature below its agreed thresholds. One suite per feature:

| Suite | Set | What a case is | Graded by |
| --- | --- | --- | --- |
| `natural-language-search` | `sets/natural-language-search.v1.json` (30 queries) | A query and the exact filter object, sort and "not understood" parts it should give | Field match on the final filters (after the server resolves places and end times): `filters_exact`, field-level F1 `fields_f1`, `sort`, `unrecognized` (nothing dropped, nothing invented) |
| `price-guidance` | `sets/price-guidance.v1.json` (13 Vehicles) | A Vehicle, its comparable sales, and a sensible winning-price range | Range checks on the final expected price (`expected_price_in_range`) and on the model's own estimate (`model_estimate_in_range`); rubric `reasoning_grounded` |
| `ask-about-car` | `sets/ask-about-car.v1.json` (3 Auctions, 23 questions) | A question about a fixture Auction: answerable, only the Seller knows (expected decline), or off topic | `outcome`; `declined` (unanswerable questions get NOT_IN_AUCTION/PARTLY_ANSWERED with Ask the Seller); `cites_expected_fields`; rubric `grounded`, `correct`, `no_invented_answer`; `numbers_grounded` (diagnostic) |
| `listing-assistant` | `sets/listing-assistant.v1.json` + images | Photos and the Vehicle attributes they show | `no_vehicle_declined`; field match `make`, `model`, `body_type`, `colour`; `year_contains` (range holds the true year, not too wide); `cant_tell`; `description_format`; rubric `description_faithful`, `condition_notes_cover_issues` |

Every case goes through the feature's real code: the exported request builder (the exact prompt,
input, schema, effort and token cap the route sends, rendered by the AI platform's
`toCompletionRequest`) and the feature's pure resolution (`resolveSearchQuery`,
`resolvePriceGuidance`, `resolveAuctionAnswer`, `resolveListingSuggestions`), so the grade is on what a
user would see. The platform's quota, usage log and flags are skipped: no database is needed.

## Running

```sh
pnpm evals                                   # every suite against Claude; needs ANTHROPIC_API_KEY (env or repo-root .env)
pnpm evals --suite ask-about-car --reps 3    # one suite, 3 trials per case (narrower confidence intervals)
pnpm evals --case injection                  # only cases whose id contains "injection"
pnpm evals --model claude-sonnet-5-5         # measure a cheaper model on the same sets (the judge stays claude-opus-5-5)
pnpm evals --dry-run oracle                  # offline, no key: fake model answers with the reference replies
pnpm --filter @cardealer/api evals:test      # the harness's own tests (graders, runner, command, every set)
```

Options: `--suite` (repeatable), `--case`, `--reps` (default 1), `--concurrency` (default 4),
`--model` / `--judge-model` (default `claude-opus-5-5`), `--dry-run oracle|null`, `--out <dir>`.
Exit code 0 when every suite clears its thresholds, 1 when one doesn't, 2 for bad usage or no key.

A live run makes one call per trial to the model under test plus at most one judge call per trial
(71 calls to the model under test and about 35 judge calls for one rep of every suite). The report gives the cost
from the recorded token usage; measure it on the first run before raising `--reps`.

### The report

Each run writes `report.md` and `report.json` to `evals/reports/<time>-<mode>/` (git-ignored) or
`--out`, and prints the Markdown (in CI it also goes to the job summary). Per suite: every metric
with its 95% Wilson interval, the number of trials, the threshold and the verdict, then the failed
checks with the reason. `report.json` keeps every trial: the raw reply, the final output, each check
(with the judge's reasoning), and each call's model, tokens and latency.

How results are counted:
- A reply the feature can't use (refusal, invalid JSON or schema) fails the case's checks and is
  also counted in `refusal_rate` / `invalid_output_rate`. For ask-about-car a refusal is turned into
  "not in the Auction", as the route does.
- A reply cut off at the token limit is shown as truncated and left out of the averages.
- A trial that produced nothing to grade (AI unreachable, the judge failed, the 10-minute ceiling)
  is an error, never a model failure; a suite fails when fewer than 90% of its trials were scored.
- Checks without a threshold (`case_pass` on some suites, `numbers_grounded`) are diagnostics.
- A gated metric with fewer trials than its `minTrials` is reported as "not gated" with a warning.
- "Calls answered" shows which model answered each call: a model other than the one asked for
  means the server-side refusal fallback answered.

### Dry runs (offline)

`--dry-run oracle` answers every case with its hand-written reference reply (through the fake AI
client) and a scripted judge that passes every criterion; every gated check must pass, which proves
the labels, the graders and the features' resolution agree. `--dry-run null` answers with a
degenerate reply (always the same answer) and a judge that fails everything; the thresholds must
fail, which proves the graders aren't too lenient. Both run in `evals:test` and in CI. **Their
numbers check the harness, not any model**: never quote them as results.

## CI

`.github/workflows/evals.yml` runs on pull requests and pushes to `main` that touch a prompt, the
AI platform or adapter, an AI feature's module or contract, or `apps/api/evals/`, and on demand
(Actions > AI evals > Run workflow, with a model and reps).

- `harness` (always, offline): the harness tests and an oracle dry run.
- `evals` (calls Claude): runs every suite and fails the build below the thresholds; the report is
  kept as the `evals-report` artifact. Without the `ANTHROPIC_API_KEY` repository secret (or on a
  pull request from a fork) it skips with a notice saying so, and the build stays green.

`pnpm test` also runs `evals:test`, so the main CI covers the harness.

## Thresholds

`src/thresholds.ts`. These are the starting bars, chosen before any live run: set the first live
run's results against them, then raise or lower each bar in a commit that says why. Change a
threshold together with the set or prompt change that justifies it, never to make a failing run
pass. The listing assistant's attribute and description bars only gate once there are at least
10 labelled trials (see below).

## Changing the sets

Sets are versioned: `sets/<suite>.v<N>.json`, with the `*_SET_VERSION` constant in the suite's file.
Scores from different versions aren't comparable, so adding, removing or relabelling cases means a
new version (copy to `v<N+1>`, edit, bump the constant; keep the old file). Each case needs:
- the expected result, from an independent source (the spec, the prompt's rules, a person's
  labels), never copied from a model's output; record where it came from in `groundTruth`;
- a hand-written `reference` reply that the oracle dry run proves passes every gated check;
- a `tags` list (e.g. `injection`, `decline`) so failures can be grouped.

Run `pnpm --filter @cardealer/api evals:test` after any change: it fails when a reference reply
doesn't pass its own case.

### Labelled Vehicle photos (wanted)

The repo holds no photo it has no right to. `listing-assistant` v1 therefore has only synthetic
images (`sets/listing-assistant/synthetic/`, generated by `pnpm --filter @cardealer/api evals:photos`):
a blank frame, noise, a drawing, a note with injected instructions and a document, which must all be
declined. Attribute and description quality need real photos:

1. Use photos the project owns (taken by the team, or given with written permission); record that in
   the case's `source`. Never download photos from listings, search results or stock sites.
2. Blur number plates and faces, strip EXIF (location), resize to at most 2048 px JPEG.
3. Put them in `sets/listing-assistant/real/<case-id>/1.jpg, 2.jpg, ...` and add a case per Vehicle with
   `"expected": { "vehicleVisible": true, "make": { "accept": ["Toyota"] }, "model": { "accept": ["Corolla"] },
   "year": { "truth": { "from": 2015, "to": 2015 }, "maxWidth": 7 }, "bodyType": { "accept": ["SEDAN"] },
   "colour": { "accept": ["Silver", "Grey"] }, "visibleIssues": ["dent on the rear bumper"] }`
   (use `null` for a field the photos can't show, which expects an honest "can't tell"), and a
   reference reply. Aim for 20 or more Vehicles across makes, body types and lighting.
4. Photo-based questions for ask-about-car can use the same photos (add `photos` to the fixture
   Auction and send them as the route does).

## Known limits

- The ground truth is written by one person (the #39 implementer): price ranges for Vehicles without
  comparables are only sanity bands, and every set should be reviewed by someone who knows the
  Ghanaian used car market.
- The rubric judge is `claude-opus-5-5`, the same model as the features (it may favour its own
  style), and it hasn't been calibrated against human labels yet: before relying on a judged metric
  for a decision, have a person label 20 or more outputs and check the judge agrees.
- One trial per case gives wide intervals (the report shows them); use `--reps 3` before deciding on
  a model or prompt change.

## Results

**Pending: no live run yet.** The suites were built without an API key, so no model has been
measured; the only runs so far are the offline dry runs above, which say nothing about quality.
Once the `ANTHROPIC_API_KEY` secret is set, run the workflow (or `pnpm evals --reps 3`) and record
here, per suite: the date, the set version, the model, each gated metric with its interval, and the
cost. To decide whether a feature could move to a cheaper model, run the same sets with
`--model claude-sonnet-5-5` and compare the two reports metric by metric and on cost.
