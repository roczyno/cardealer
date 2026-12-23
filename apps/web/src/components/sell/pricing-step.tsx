import { useFormContext, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { fromLocalInput, toLocalInput, type AuctionFormValues } from "./auction-form";
import { PriceGuidancePanel } from "./price-guidance";
import { StepSection } from "./step-section";

const HOUR = 60 * 60 * 1000;
const DURATIONS = [
  { label: "1 day", ms: 24 * HOUR },
  { label: "3 days", ms: 3 * 24 * HOUR },
  { label: "7 days", ms: 7 * 24 * HOUR },
  { label: "14 days", ms: 14 * 24 * HOUR },
];

function CedisInput(props: React.ComponentProps<typeof Input>) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">GH₵</span>
      <Input inputMode="numeric" className="pl-12" {...props} />
    </div>
  );
}

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Step 3: Starting Bid, optional Buy Now Price (with AI price guidance), and when bidding opens and closes. */
export function PricingStep() {
  const form = useFormContext<AuctionFormValues>();
  const { errors } = form.formState;
  const { register } = form;
  const startMode = useWatch({ control: form.control, name: "startMode" });
  const startsAt = useWatch({ control: form.control, name: "startsAt" });

  const setDuration = (ms: number) => {
    const start = startMode === "LATER" ? (fromLocalInput(startsAt) ?? new Date()) : new Date();
    form.setValue("endsAt", toLocalInput(new Date(start.getTime() + ms)), { shouldDirty: true, shouldValidate: true });
  };

  return (
    <div className="grid gap-8">
      <StepSection title="Pricing" description="Amounts in whole Ghana cedis.">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="sell-starting-bid" label="Starting Bid" hint="The lowest first Bid you'll accept." error={errors.startingBid?.message}>
            {(control) => <CedisInput {...control} placeholder="50,000" {...register("startingBid")} />}
          </FormField>
          <FormField
            id="sell-buy-now"
            label="Buy Now Price (optional)"
            hint="Anyone may buy at this price while the Current Bid is lower; it ends the Auction at once."
            error={errors.buyNowPrice?.message}
          >
            {(control) => <CedisInput {...control} placeholder="90,000" {...register("buyNowPrice")} />}
          </FormField>
        </div>
        <PriceGuidancePanel />
      </StepSection>

      <StepSection title="Timing" description={`Times are in your time zone (${timeZone}). Auctions run from 1 hour to 30 days.`}>
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Bidding opens</legend>
          <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" value="NOW" className="size-4 accent-primary" {...register("startMode")} />
              As soon as I publish
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" value="LATER" className="size-4 accent-primary" {...register("startMode")} />
              At a time I choose
            </label>
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className={cn(startMode !== "LATER" && "hidden")}>
            <FormField id="sell-starts-at" label="Start time" error={errors.startsAt?.message}>
              {(control) => <Input {...control} type="datetime-local" {...register("startsAt")} />}
            </FormField>
          </div>
          <FormField id="sell-ends-at" label="End time" hint="A Bid in the final 2 minutes extends it by 2 minutes." error={errors.endsAt?.message}>
            {(control) => <Input {...control} type="datetime-local" {...register("endsAt")} />}
          </FormField>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Run for</span>
          {DURATIONS.map(({ label, ms }) => (
            <Button key={label} type="button" variant="outline" size="sm" onClick={() => setDuration(ms)}>
              {label}
            </Button>
          ))}
        </div>
      </StepSection>
    </div>
  );
}
