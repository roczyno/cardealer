import { emptyAuctionForm, type AuctionFormValues } from "./auction-form";

/**
 * The wizard's local draft: the form and the step, in this browser's localStorage, per user. Photos
 * are uploads the API forgets after 24 hours, so older ones are dropped when the draft is read.
 */
export interface AuctionDraft {
  savedAt: string;
  step: number;
  values: AuctionFormValues;
}

const VERSION = 1;
/** Uploads unused for 24 hours are refused; drop them a little before that. */
const PHOTO_MAX_AGE_MS = 23 * 60 * 60 * 1000;

const keyFor = (userId: string) => `cardealer.auction-draft.v${VERSION}.${userId}`;

export function loadDraft(userId: string, now = new Date()): (AuctionDraft & { droppedPhotos: number }) | null {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    if (!raw) return null;
    const draft = JSON.parse(raw) as AuctionDraft;
    // Fill in anything a newer form added, so an old draft never leaves a field undefined.
    const blank = emptyAuctionForm(now);
    const values: AuctionFormValues = {
      ...blank,
      ...draft.values,
      vehicle: { ...blank.vehicle, ...draft.values.vehicle },
      location: { ...blank.location, ...draft.values.location },
    };
    const photos = (values.photos ?? []).filter((photo) => now.getTime() - Date.parse(photo.uploadedAt) < PHOTO_MAX_AGE_MS);
    return {
      savedAt: draft.savedAt,
      step: Number.isInteger(draft.step) ? draft.step : 0,
      values: { ...values, photos },
      droppedPhotos: values.photos.length - photos.length,
    };
  } catch {
    return null;
  }
}

export function saveDraft(userId: string, draft: Omit<AuctionDraft, "savedAt">): void {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify({ ...draft, savedAt: new Date().toISOString() } satisfies AuctionDraft));
  } catch {
    // Storage full or disabled: the wizard still works, only without a draft.
  }
}

export function clearDraft(userId: string): void {
  try {
    localStorage.removeItem(keyFor(userId));
  } catch {
    // Nothing to clear.
  }
}
