/** Words that carry no meaning in a search or an answer ("show me cars in ..."): ignored when matching phrases. */
const FILLER = new Set(
  "a an the and or for with my me i want show please in on at of to from by cars car auctions auction any some that is are it this".split(" "),
);

/** A name compared loosely: "Land-Cruiser", "land cruiser" and "LandCruiser" are the same. */
export const normalizeName = (text: string) => text.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Lower-case words (letters and digits), filler words left out unless `keepFiller`. */
export function words(text: string, keepFiller = false): string[] {
  const all = text.normalize("NFKD").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return keepFiller ? all : all.filter((word) => !FILLER.has(word));
}

const shareAWord = (a: string, b: string) => {
  const wordsOfB = new Set(words(b));
  return words(a).some((word) => wordsOfB.has(word));
};

/**
 * Whether two lists of phrases say the same things, loosely: every expected phrase shares a meaningful
 * word with some actual phrase, and every actual phrase with some expected one. Returns what didn't match.
 */
export function matchPhrases(expected: string[], actual: string[]): { missing: string[]; unexpected: string[] } {
  return {
    missing: expected.filter((phrase) => !actual.some((candidate) => shareAWord(phrase, candidate))),
    unexpected: actual.filter((phrase) => !expected.some((candidate) => shareAWord(phrase, candidate))),
  };
}
