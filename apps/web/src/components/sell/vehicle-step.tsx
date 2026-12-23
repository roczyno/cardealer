import { BodyTypeSchema, ConditionIssueSchema, FuelTypeSchema, GHANA_REGIONS, GhanaRegionSchema, TransmissionSchema } from "@cardealer/contracts";
import { useFormContext, useWatch } from "react-hook-form";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { bodyTypeLabel, CONDITION_ISSUE_LABELS, fuelTypeLabel, regionLabel, transmissionLabel } from "@/lib/vehicle-labels";
import type { AuctionFormValues } from "./auction-form";
import { StepSection } from "./step-section";

/** Step 1: the Vehicle, its condition and where it can be seen. */
export function VehicleStep() {
  const form = useFormContext<AuctionFormValues>();
  const { errors } = form.formState;
  const { register } = form;
  const fuelType = useWatch({ control: form.control, name: "vehicle.fuelType" });
  const region = useWatch({ control: form.control, name: "location.region" });
  const cities: readonly string[] = region ? GHANA_REGIONS[region].cities : [];
  const vehicleErrors = errors.vehicle;

  return (
    <div className="grid gap-8">
      <StepSection title="The car" description="Exactly what buyers will bid on.">
        <FormField id="sell-title" label="Listing title" hint="e.g. 2018 Toyota Corolla LE, one owner" error={errors.title?.message}>
          {(control) => <Input {...control} maxLength={120} {...register("title")} />}
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="sell-make" label="Make" error={vehicleErrors?.make?.message}>
            {(control) => <Input {...control} autoComplete="off" maxLength={60} placeholder="Toyota" {...register("vehicle.make")} />}
          </FormField>
          <FormField id="sell-model" label="Model" error={vehicleErrors?.model?.message}>
            {(control) => <Input {...control} autoComplete="off" maxLength={60} placeholder="Corolla" {...register("vehicle.model")} />}
          </FormField>
          <FormField id="sell-year" label="Year" error={vehicleErrors?.year?.message}>
            {(control) => <Input {...control} inputMode="numeric" placeholder="2018" {...register("vehicle.year")} />}
          </FormField>
          <FormField id="sell-mileage" label="Mileage (km)" error={vehicleErrors?.mileageKm?.message}>
            {(control) => <Input {...control} inputMode="numeric" placeholder="84,000" {...register("vehicle.mileageKm")} />}
          </FormField>
          <FormField id="sell-colour" label="Exterior colour" error={vehicleErrors?.colour?.message}>
            {(control) => <Input {...control} maxLength={40} placeholder="Silver" {...register("vehicle.colour")} />}
          </FormField>
          <FormField id="sell-transmission" label="Transmission" error={vehicleErrors?.transmission?.message}>
            {(control) => (
              <NativeSelect {...control} {...register("vehicle.transmission")}>
                <option value="">Choose…</option>
                {TransmissionSchema.options.map((option) => (
                  <option key={option} value={option}>
                    {transmissionLabel(option)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField id="sell-fuel" label="Fuel type" error={vehicleErrors?.fuelType?.message}>
            {(control) => (
              <NativeSelect {...control} {...register("vehicle.fuelType")}>
                <option value="">Choose…</option>
                {FuelTypeSchema.options.map((option) => (
                  <option key={option} value={option}>
                    {fuelTypeLabel(option)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          {fuelType !== "ELECTRIC" && (
            <FormField id="sell-engine" label="Engine size (cc)" error={vehicleErrors?.engineSizeCc?.message}>
              {(control) => <Input {...control} inputMode="numeric" placeholder="1,800" {...register("vehicle.engineSizeCc")} />}
            </FormField>
          )}
          <FormField id="sell-body" label="Body type" error={vehicleErrors?.bodyType?.message}>
            {(control) => (
              <NativeSelect {...control} {...register("vehicle.bodyType")}>
                <option value="">Choose…</option>
                {BodyTypeSchema.options.map((option) => (
                  <option key={option} value={option}>
                    {bodyTypeLabel(option)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField id="sell-vin" label="VIN (optional)" hint="17 characters, on the dashboard or door frame" error={vehicleErrors?.vin?.message}>
            {(control) => <Input {...control} autoComplete="off" maxLength={17} className="uppercase" {...register("vehicle.vin")} />}
          </FormField>
        </div>
        <FormField
          id="sell-description"
          label="Description"
          hint="History, servicing, extras: at least 20 characters."
          error={vehicleErrors?.description?.message}
        >
          {(control) => <Textarea {...control} rows={5} maxLength={5000} {...register("vehicle.description")} />}
        </FormField>
      </StepSection>

      <StepSection title="Condition" description="Tick any known issues. Honest listings sell with fewer surprises.">
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">Known issues</legend>
          {ConditionIssueSchema.options.map((issue) => (
            <label key={issue} className="flex items-center gap-2 text-sm">
              <input type="checkbox" value={issue} className="size-4 accent-primary" {...register("vehicle.conditionIssues")} />
              {CONDITION_ISSUE_LABELS[issue]}
            </label>
          ))}
        </fieldset>
        <FormField id="sell-condition-notes" label="Condition notes (optional)" error={vehicleErrors?.conditionNotes?.message}>
          {(control) => <Textarea {...control} rows={3} maxLength={2000} {...register("vehicle.conditionNotes")} />}
        </FormField>
      </StepSection>

      <StepSection title="Location" description="Where buyers can inspect the car.">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="sell-region" label="Region" error={errors.location?.region?.message}>
            {(control) => (
              <NativeSelect
                {...control}
                {...register("location.region", {
                  onChange: () => form.setValue("location.city", "", { shouldDirty: true }),
                })}
              >
                <option value="">Choose…</option>
                {GhanaRegionSchema.options.map((option) => (
                  <option key={option} value={option}>
                    {regionLabel(option)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField id="sell-city" label="City or town" error={errors.location?.city?.message}>
            {(control) => (
              <NativeSelect {...control} {...register("location.city")}>
                <option value="">{region ? "Choose…" : "Choose a region first"}</option>
                {cities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
        </div>
      </StepSection>
    </div>
  );
}
