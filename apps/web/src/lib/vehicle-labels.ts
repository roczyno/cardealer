import type { ConditionIssue } from "@cardealer/contracts";
import { OPTION_FILTERS } from "./auction-filters";

/** How each Vehicle choice reads (the same words the browse filters use). */
export const transmissionLabel = OPTION_FILTERS.transmission.label;
export const fuelTypeLabel = OPTION_FILTERS.fuelType.label;
export const bodyTypeLabel = OPTION_FILTERS.bodyType.label;
export const regionLabel = OPTION_FILTERS.region.label;

export const CONDITION_ISSUE_LABELS: Record<ConditionIssue, string> = {
  ACCIDENT_DAMAGE: "Accident damage",
  FLOOD_DAMAGE: "Flood damage",
  ENGINE_PROBLEMS: "Engine problems",
  TRANSMISSION_PROBLEMS: "Gearbox problems",
  ELECTRICAL_PROBLEMS: "Electrical problems",
  SUSPENSION_PROBLEMS: "Suspension problems",
  BRAKE_PROBLEMS: "Brake problems",
  AIR_CONDITIONING_FAULTY: "Air conditioning faulty",
  WARNING_LIGHTS_ON: "Warning lights on",
  RUST: "Rust",
  PAINT_DAMAGE: "Paint damage",
  INTERIOR_DAMAGE: "Interior damage",
  TYRES_WORN: "Worn tyres",
};

const number = new Intl.NumberFormat("en-GH");

/** "1,800 cc", or "Electric" when there is no engine size. */
export const formatEngineSize = (cc: number | null) => (cc === null ? "Electric" : `${number.format(cc)} cc`);
