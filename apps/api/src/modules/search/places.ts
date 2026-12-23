import { GHANA_REGIONS, type GhanaRegion } from "@cardealer/contracts";

const normalize = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Every name a place can be found by (normalized) -> its region. Region names, keys and every city. */
const PLACES = new Map<string, GhanaRegion>();
for (const [key, { name, cities }] of Object.entries(GHANA_REGIONS) as Array<
  [GhanaRegion, (typeof GHANA_REGIONS)[GhanaRegion]]
>) {
  PLACES.set(normalize(name), key);
  PLACES.set(normalize(key), key);
  for (const city of cities) {
    PLACES.set(normalize(city), key);
    // "Takoradi" for "Sekondi-Takoradi", "Dunkwa" for "Dunkwa-on-Offin".
    for (const part of city.split("-")) if (part.length > 3 && !PLACES.has(normalize(part))) PLACES.set(normalize(part), key);
  }
}

/**
 * The region a place name is in: a region ("Ashanti", "Greater Accra region") or one of its cities or
 * towns from `GHANA_REGIONS` ("Kumasi", "near Accra"). Null when it isn't in the lists.
 */
export function regionOfPlace(place: string): GhanaRegion | null {
  const name = normalize(place)
    .replace(/^(near|around|in|at|close to)\s+/, "")
    .replace(/\s+region$/, "");
  return PLACES.get(name) ?? null;
}

/** The region and city lists as the model reads them, one region per line. */
export const PLACE_LIST = Object.values(GHANA_REGIONS)
  .map(({ name, cities }) => `- ${name} region: ${cities.join(", ")}`)
  .join("\n");
