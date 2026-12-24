import { GHANA_REGIONS } from "@cardealer/contracts";
import type { ReactNode } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { formatMileage, formatPesewas, parseWhole } from "@/lib/format";
import { bodyTypeLabel, CONDITION_ISSUE_LABELS, fuelTypeLabel, transmissionLabel } from "@/lib/vehicle-labels";
import { fromLocalInput, stepIndex, type AuctionFormValues } from "./auction-form";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function ReviewSection({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-5" aria-label={title}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={onEdit} aria-label={`Edit ${title.toLowerCase()}`}>
          Edit
        </Button>
      </div>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="font-medium break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const cedis = (text: string) => {
  const value = parseWhole(text);
  return value === null ? "—" : formatPesewas(value * 100);
};

/** Step 4: everything as buyers will see it, with a way back to each step. */
export function ReviewStep({ goTo }: { goTo: (step: number) => void }) {
  const form = useFormContext<AuctionFormValues>();
  const values = useWatch({ control: form.control }) as AuctionFormValues;
  const { vehicle, location, photos } = values;
  const mileage = parseWhole(vehicle.mileageKm);
  const startsAt = values.startMode === "LATER" ? fromLocalInput(values.startsAt) : null;
  const endsAt = fromLocalInput(values.endsAt);

  return (
    <div className="grid gap-6">
      <ReviewSection title="Vehicle details" onEdit={() => goTo(stepIndex("vehicle"))}>
        <p className="text-base font-semibold">{values.title}</p>
        <Facts
          rows={[
            ["Vehicle", `${vehicle.year} ${vehicle.make} ${vehicle.model}`],
            ["Mileage", mileage === null ? "—" : formatMileage(mileage)],
            ["Engine", vehicle.fuelType === "ELECTRIC" ? "Electric" : `${vehicle.engineSizeCc} cc`],
            ["Colour", vehicle.colour],
            ["Transmission", vehicle.transmission ? transmissionLabel(vehicle.transmission) : "—"],
            ["Fuel", vehicle.fuelType ? fuelTypeLabel(vehicle.fuelType) : "—"],
            ["Body type", vehicle.bodyType ? bodyTypeLabel(vehicle.bodyType) : "—"],
            ["Known issues", vehicle.conditionIssues.length ? vehicle.conditionIssues.map((issue) => CONDITION_ISSUE_LABELS[issue]).join(", ") : "None"],
            ...(vehicle.conditionNotes.trim() ? [["Condition notes", vehicle.conditionNotes] as [string, ReactNode]] : []),
            ...(vehicle.vin.trim() ? [["VIN", vehicle.vin.toUpperCase()] as [string, ReactNode]] : []),
            ["Location", location.region ? `${location.city}, ${GHANA_REGIONS[location.region].name}` : "—"],
          ]}
        />
        <p className="text-sm whitespace-pre-line text-muted-foreground">{vehicle.description}</p>
      </ReviewSection>

      <ReviewSection title="Photos" onEdit={() => goTo(stepIndex("photos"))}>
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Photos to publish">
          {photos.map((photo, index) => (
            <li key={photo.id} className="shrink-0">
              <img
                src={photo.url}
                alt={index === 0 ? "Cover photo" : `Photo ${index + 1}`}
                className="h-20 w-28 rounded-md bg-secondary object-cover"
              />
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          {photos.length === 1 ? "1 photo" : `${photos.length} photos`}; the first is the Cover Photo.
        </p>
      </ReviewSection>

      <ReviewSection title="Pricing and timing" onEdit={() => goTo(stepIndex("pricing"))}>
        <Facts
          rows={[
            ["Starting Bid", cedis(values.startingBid)],
            ["Buy Now Price", values.buyNowPrice.trim() ? cedis(values.buyNowPrice) : "None"],
            ["Bidding opens", startsAt ? dateTime.format(startsAt) : "When you publish"],
            ["Bidding closes", endsAt ? dateTime.format(endsAt) : "—"],
          ]}
        />
      </ReviewSection>
      <p className="text-sm text-muted-foreground">
        Once published, the listing can't be edited. Before the first Bid you can still close it early or delete it.
      </p>
    </div>
  );
}
