import { ArrowLeft, ArrowRight, ImagePlus, LoaderCircle, RotateCw, Star, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { MAX_PHOTOS_PER_AUCTION, PHOTO_ACCEPT, PhotoUploadError, uploadPhoto } from "@/api/photos";
import { ApiError } from "@/api/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AuctionFormValues, DraftPhoto } from "./auction-form";
import { ListingAssistantSlot } from "./listing-assistant-slot";
import { StepSection } from "./step-section";

/** Photos uploaded at once; the rest wait their turn. */
const PARALLEL_UPLOADS = 3;

interface PendingUpload {
  key: string;
  file: File;
  preview: string;
  progress: number;
  status: "queued" | "uploading" | "failed";
  error: string | null;
}

const uploadErrorMessage = (error: unknown) =>
  error instanceof PhotoUploadError || error instanceof ApiError ? error.message : "The photo could not be uploaded. Please try again.";

/**
 * Step 1: photos. Each picked file is resized in the browser and uploaded straight to storage at once;
 * finished ones join the form's `photos` in order (the first is the Cover Photo) and can be reordered.
 * Reports how many uploads are still running, so the wizard can wait for them.
 */
export function PhotosStep({ onBusyChange }: { onBusyChange: (busy: boolean) => void }) {
  const form = useFormContext<AuctionFormValues>();
  const photos = useWatch({ control: form.control, name: "photos" });
  const [uploads, setUploads] = useState<PendingUpload[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const error = form.formState.errors.photos;

  const busy = uploads.some((upload) => upload.status !== "failed");
  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);

  const update = (key: string, change: Partial<PendingUpload>) =>
    setUploads((current) => current.map((upload) => (upload.key === key ? { ...upload, ...change } : upload)));

  // Files waiting for an upload slot, and how many uploads are running (refs: upload callbacks read them).
  const queue = useRef<PendingUpload[]>([]);
  const running = useRef(0);

  /** Starts queued uploads while fewer than PARALLEL_UPLOADS are running. */
  function pump() {
    while (running.current < PARALLEL_UPLOADS && queue.current.length > 0) {
      const upload = queue.current.shift() as PendingUpload;
      running.current += 1;
      update(upload.key, { status: "uploading", progress: 0, error: null });
      uploadPhoto(upload.file, { onProgress: (progress) => update(upload.key, { progress }) })
        .then((photo) => {
          const added: DraftPhoto = { ...photo, uploadedAt: new Date().toISOString() };
          form.setValue("photos", [...form.getValues("photos"), added], { shouldDirty: true, shouldValidate: true });
          URL.revokeObjectURL(upload.preview);
          setUploads((current) => current.filter((item) => item.key !== upload.key));
        })
        .catch((reason: unknown) => update(upload.key, { status: "failed", error: uploadErrorMessage(reason) }))
        .finally(() => {
          running.current -= 1;
          pump();
        });
    }
  }

  function enqueue(items: PendingUpload[]) {
    queue.current.push(...items);
    pump();
  }

  function addFiles(files: File[]) {
    setNotice(null);
    const room = MAX_PHOTOS_PER_AUCTION - photos.length - uploads.length;
    const accepted = files.slice(0, Math.max(0, room));
    if (accepted.length < files.length) {
      setNotice(`An Auction can have up to ${MAX_PHOTOS_PER_AUCTION} photos: ${files.length - accepted.length} not added.`);
    }
    const items = accepted.map((file) => ({
      key: crypto.randomUUID(),
      file,
      preview: URL.createObjectURL(file),
      progress: 0,
      status: "queued" as const,
      error: null,
    }));
    setUploads((current) => [...current, ...items]);
    enqueue(items);
  }

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    addFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    addFiles(Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith("image/")));
  };

  const setPhotos = (next: DraftPhoto[]) => form.setValue("photos", next, { shouldDirty: true, shouldValidate: true });
  const move = (from: number, to: number) => {
    const next = [...photos];
    const [photo] = next.splice(from, 1);
    if (!photo) return;
    next.splice(to, 0, photo);
    setPhotos(next);
  };
  const removeUpload = (upload: PendingUpload) => {
    URL.revokeObjectURL(upload.preview);
    setUploads((current) => current.filter((item) => item.key !== upload.key));
  };

  return (
    <div className="grid gap-8">
      <StepSection
        title="Photos"
        description={`Up to ${MAX_PHOTOS_PER_AUCTION}. The first is the Cover Photo buyers see in results; reorder them any time before publishing.`}
      >
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-6 text-center transition-colors",
            dragging ? "border-primary bg-secondary" : "border-border",
            error && "border-destructive/50",
          )}
        >
          <ImagePlus className="size-8 text-brand-ink" aria-hidden />
          <p className="text-sm text-muted-foreground">Drag photos here, or</p>
          <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
            Choose photos
          </Button>
          <label htmlFor={inputId} className="sr-only">
            Add photos
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept={PHOTO_ACCEPT}
            multiple
            className="sr-only"
            tabIndex={-1}
            onChange={onPick}
            aria-describedby={error ? `${inputId}-error` : undefined}
          />
          <p className="text-xs text-muted-foreground">Large photos are resized on your device before upload.</p>
        </div>
        {error?.message && (
          <p id={`${inputId}-error`} className="text-sm text-destructive">
            {error.message}
          </p>
        )}
        {notice && <Alert role="status">{notice}</Alert>}

        {(photos.length > 0 || uploads.length > 0) && (
          <ol aria-label="Photos" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((photo, index) => (
              <li key={photo.id} className="flex flex-col overflow-hidden rounded-lg border bg-card">
                <div className="relative">
                  <img src={photo.url} alt={`Photo ${index + 1}`} className="aspect-[4/3] w-full bg-secondary object-cover" />
                  {index === 0 && (
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">
                      <Star className="size-3 fill-current" aria-hidden />
                      Cover photo
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 p-1.5">
                  <div className="flex">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      disabled={index === 0}
                      onClick={() => move(index, index - 1)}
                      aria-label={`Move photo ${index + 1} earlier`}
                    >
                      <ArrowLeft />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      disabled={index === photos.length - 1}
                      onClick={() => move(index, index + 1)}
                      aria-label={`Move photo ${index + 1} later`}
                    >
                      <ArrowRight />
                    </Button>
                    {index > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() => move(index, 0)}
                        aria-label={`Make photo ${index + 1} the cover`}
                      >
                        <Star />
                      </Button>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 text-muted-foreground hover:text-destructive"
                    onClick={() => setPhotos(photos.filter((item) => item.id !== photo.id))}
                    aria-label={`Remove photo ${index + 1}`}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </li>
            ))}
            {uploads.map((upload) => (
              <li key={upload.key} className="flex flex-col overflow-hidden rounded-lg border bg-card" aria-label={`Uploading ${upload.file.name}`}>
                <div className="relative">
                  <img src={upload.preview} alt="" className="aspect-[4/3] w-full bg-secondary object-cover opacity-60" />
                  {upload.status !== "failed" && (
                    <div className="absolute inset-x-2 bottom-2 h-1.5 overflow-hidden rounded-full bg-white/70">
                      <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(upload.progress * 100)}%` }} />
                    </div>
                  )}
                </div>
                {upload.status === "failed" ? (
                  <div className="grid gap-1.5 p-2">
                    <p className="text-xs text-destructive">{upload.error}</p>
                    <div className="flex gap-1">
                      <Button type="button" variant="outline" size="sm" onClick={() => {
                          update(upload.key, { status: "queued", error: null });
                          enqueue([upload]);
                        }}>
                        <RotateCw aria-hidden /> Retry
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => removeUpload(upload)}>
                        Remove
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="flex items-center gap-1.5 p-2 text-xs text-muted-foreground">
                    <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                    {upload.status === "queued" ? "Waiting…" : "Uploading…"}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </StepSection>

      <ListingAssistantSlot photos={photos} />
    </div>
  );
}
