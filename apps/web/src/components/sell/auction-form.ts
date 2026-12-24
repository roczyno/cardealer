import {
  CreateAuctionRequestSchema,
  type BodyType,
  type ConditionIssue,
  type FuelType,
  type GhanaRegion,
  type Transmission,
} from "@cardealer/contracts";
import type { FieldErrors, Resolver } from "react-hook-form";
import type { NewAuction } from "@/api/auctions";
import { parseWhole } from "@/lib/format";

/** An uploaded photo in the wizard. Uploads must be used within 24 hours, so the time is kept for the draft. */
export interface DraftPhoto {
  id: string;
  url: string;
  uploadedAt: string;
}

/**
 * What the create-Auction wizard edits: the request's fields as the inputs hold them (numbers as
 * typed text, money in whole cedis, times as `datetime-local` values in the browser's time zone).
 * `toNewAuction` turns them into the API request.
 */
export interface AuctionFormValues {
  title: string;
  vehicle: {
    make: string;
    model: string;
    year: string;
    mileageKm: string;
    engineSizeCc: string;
    colour: string;
    transmission: Transmission | "";
    fuelType: FuelType | "";
    bodyType: BodyType | "";
    conditionIssues: ConditionIssue[];
    conditionNotes: string;
    description: string;
    vin: string;
  };
  location: { region: GhanaRegion | ""; city: string };
  photos: DraftPhoto[];
  startingBid: string;
  buyNowPrice: string;
  startMode: "NOW" | "LATER";
  startsAt: string;
  endsAt: string;
}

/**
 * Every field path the wizard validates, by step. Photos come first, so the listing assistant can
 * suggest the Vehicle details from them before the Seller fills those in.
 */
export const STEPS = [
  { id: "photos", title: "Photos", fields: ["photos"] },
  {
    id: "vehicle",
    title: "Vehicle details",
    fields: [
      "title",
      "vehicle.make",
      "vehicle.model",
      "vehicle.year",
      "vehicle.mileageKm",
      "vehicle.engineSizeCc",
      "vehicle.colour",
      "vehicle.transmission",
      "vehicle.fuelType",
      "vehicle.bodyType",
      "vehicle.conditionIssues",
      "vehicle.conditionNotes",
      "vehicle.description",
      "vehicle.vin",
      "location.region",
      "location.city",
    ],
  },
  { id: "pricing", title: "Pricing and timing", fields: ["startingBid", "buyNowPrice", "startsAt", "endsAt"] },
  { id: "review", title: "Review and publish", fields: [] },
] as const;
export type StepId = (typeof STEPS)[number]["id"];
export type FormField = (typeof STEPS)[number]["fields"][number];

/** The position of a step in the wizard. */
export const stepIndex = (id: StepId): number => STEPS.findIndex((step) => step.id === id);

/** The step a field (or an API error path such as `vehicle.year` or `photoIds.2`) belongs to. */
export function stepOfField(path: string): number {
  const field = formFieldOf(path);
  const index = STEPS.findIndex((step) => (step.fields as readonly string[]).includes(field));
  return index === -1 ? stepIndex("vehicle") : index;
}

/** The wizard field for a request path: `photoIds.<i>` is the photos field; the rest match. */
export function formFieldOf(path: string): string {
  return path.startsWith("photoIds") ? "photos" : path;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A `datetime-local` value (browser time zone, to the minute) for an instant. */
export function toLocalInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The instant a `datetime-local` value names in the browser's time zone, or null when empty or invalid. */
export function fromLocalInput(value: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** A blank form: bidding opens on publish and closes in 7 days, on the hour. */
export function emptyAuctionForm(now = new Date()): AuctionFormValues {
  const onTheHour = (ms: number) => {
    const date = new Date(now.getTime() + ms);
    date.setMinutes(0, 0, 0);
    return toLocalInput(date);
  };
  return {
    title: "",
    vehicle: {
      make: "",
      model: "",
      year: "",
      mileageKm: "",
      engineSizeCc: "",
      colour: "",
      transmission: "",
      fuelType: "",
      bodyType: "",
      conditionIssues: [],
      conditionNotes: "",
      description: "",
      vin: "",
    },
    location: { region: "", city: "" },
    photos: [],
    startingBid: "",
    buyNowPrice: "",
    startMode: "NOW",
    startsAt: onTheHour(DAY + HOUR),
    endsAt: onTheHour(7 * DAY + HOUR),
  };
}

const cedisToPesewas = (text: string) => {
  const cedis = parseWhole(text);
  return cedis === null ? null : cedis * 100;
};

/** The API request for the form's values (only meaningful once `validateAuctionForm` finds nothing). */
export function toNewAuction(values: AuctionFormValues): NewAuction {
  const { vehicle } = values;
  const electric = vehicle.fuelType === "ELECTRIC";
  return {
    title: values.title,
    vehicle: {
      make: vehicle.make,
      model: vehicle.model,
      year: parseWhole(vehicle.year) ?? Number.NaN,
      mileageKm: parseWhole(vehicle.mileageKm) ?? Number.NaN,
      engineSizeCc: electric || vehicle.engineSizeCc.trim() === "" ? null : (parseWhole(vehicle.engineSizeCc) ?? Number.NaN),
      colour: vehicle.colour,
      transmission: vehicle.transmission as Transmission,
      fuelType: vehicle.fuelType as FuelType,
      bodyType: vehicle.bodyType as BodyType,
      conditionIssues: vehicle.conditionIssues,
      conditionNotes: vehicle.conditionNotes.trim() || null,
      description: vehicle.description,
      vin: vehicle.vin.trim() || null,
    },
    location: { region: values.location.region as GhanaRegion, city: values.location.city },
    photoIds: values.photos.map((photo) => photo.id),
    startingBid: cedisToPesewas(values.startingBid) ?? Number.NaN,
    buyNowPrice: values.buyNowPrice.trim() === "" ? null : (cedisToPesewas(values.buyNowPrice) ?? Number.NaN),
    startsAt: values.startMode === "LATER" ? (fromLocalInput(values.startsAt)?.toISOString() ?? "") : null,
    endsAt: fromLocalInput(values.endsAt)?.toISOString() ?? "",
  };
}

/** Problems with the form, by field path. Empty when it can be published. */
export type FormProblems = Partial<Record<string, string>>;

/**
 * Validates the form with the API's own schema (so the rules match exactly), plus friendlier messages
 * for empty inputs and the timing rules the API checks against its clock. Duration limits come from
 * the API's config, so those errors arrive on publish (and land on the end time field).
 */
export function validateAuctionForm(values: AuctionFormValues, now: Date): FormProblems {
  const problems: FormProblems = {};
  const add = (path: string, message: string) => {
    problems[path] ??= message;
  };
  const { vehicle } = values;

  const whole = (path: string, text: string, empty: string) => {
    if (text.trim() === "") add(path, empty);
    else if (parseWhole(text) === null) add(path, "Enter a whole number, digits only");
  };
  whole("vehicle.year", vehicle.year, "Enter the year");
  whole("vehicle.mileageKm", vehicle.mileageKm, "Enter the mileage in km");
  if (vehicle.fuelType !== "ELECTRIC") whole("vehicle.engineSizeCc", vehicle.engineSizeCc, "Enter the engine size in cc");
  const year = parseWhole(vehicle.year);
  if (year !== null && year > now.getFullYear() + 1) add("vehicle.year", `Enter a year up to ${now.getFullYear() + 1}`);
  if (!vehicle.transmission) add("vehicle.transmission", "Choose the transmission");
  if (!vehicle.fuelType) add("vehicle.fuelType", "Choose the fuel type");
  if (!vehicle.bodyType) add("vehicle.bodyType", "Choose the body type");
  if (!values.location.region) add("location.region", "Choose a region");
  if (!values.location.city) add("location.city", "Choose a city or town");
  if (values.photos.length === 0) add("photos", "Add at least one photo");
  whole("startingBid", values.startingBid, "Enter the Starting Bid");
  if (values.buyNowPrice.trim() !== "" && parseWhole(values.buyNowPrice) === null) add("buyNowPrice", "Enter a whole number of cedis");

  const startsAt = values.startMode === "LATER" ? fromLocalInput(values.startsAt) : now;
  const endsAt = fromLocalInput(values.endsAt);
  if (values.startMode === "LATER") {
    if (!startsAt) add("startsAt", "Choose when bidding opens");
    else if (startsAt <= now) add("startsAt", "Choose a start time in the future");
  }
  if (!endsAt) add("endsAt", "Choose when bidding closes");
  else if (startsAt && endsAt <= startsAt) add("endsAt", "Choose an end time after the start");

  const parsed = CreateAuctionRequestSchema.safeParse(toNewAuction(values));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = formFieldOf(issue.path.join("."));
      // Empty or unreadable inputs already have a message above.
      if (issue.code === "invalid_type" || issue.code === "invalid_value") continue;
      add(path, issue.message);
    }
  }
  return problems;
}

function setPath(target: Record<string, unknown>, path: string, value: unknown) {
  const keys = path.split(".");
  let node = target;
  for (const key of keys.slice(0, -1)) node = (node[key] ??= {}) as Record<string, unknown>;
  node[keys.at(-1) as string] = value;
}

/** react-hook-form resolver around `validateAuctionForm`. */
export const auctionFormResolver: Resolver<AuctionFormValues> = async (values) => {
  const problems = validateAuctionForm(values, new Date());
  const entries = Object.entries(problems);
  if (entries.length === 0) return { values, errors: {} };
  const errors: Record<string, unknown> = {};
  for (const [path, message] of entries) setPath(errors, path, { type: "validate", message });
  return { values: {}, errors: errors as FieldErrors<AuctionFormValues> };
};
