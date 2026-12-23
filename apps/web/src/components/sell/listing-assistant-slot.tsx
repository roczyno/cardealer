import type { DraftPhoto } from "./auction-form";

/**
 * Where the listing assistant (#35, spec 5.2) plugs into the create-Auction wizard: on the photos step,
 * under the uploaded photos. Today it renders nothing.
 *
 * For #35: wrap the UI in `<AiFeature feature="LISTING_ASSISTANT">` so it hides when AI is off, ask
 * for Suggestions from `photos` (ids and URLs of the finished uploads, in order), and offer each
 * suggested field for acceptance. Read and write the form with `useFormContext<AuctionFormValues>()`
 * (`./auction-form`): Vehicle fields are `vehicle.make`, `vehicle.model`, `vehicle.year`,
 * `vehicle.bodyType`, `vehicle.colour`, `vehicle.conditionNotes`, `vehicle.description` (all strings
 * as typed). Never overwrite a field the Seller already filled or edited: check
 * `getFieldState(name).isDirty` and that the current value is empty. Accepting a suggestion should use
 * `setValue(name, value, { shouldDirty: true, shouldValidate: true })` so the draft saves it.
 */
export function ListingAssistantSlot(_props: { photos: DraftPhoto[] }) {
  return null;
}
