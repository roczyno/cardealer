import { CommonErrorCode, PlanErrorCode, type PlanLimitReachedDetails } from "@cardealer/contracts";
import { Check, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { FormProvider, useForm, type FieldPath } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { describeError } from "@/api/auth";
import { useCreateAuction } from "@/api/auctions";
import { ApiError } from "@/api/client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { clearDraft, loadDraft, saveDraft } from "./auction-draft";
import {
  auctionFormResolver,
  emptyAuctionForm,
  formFieldOf,
  stepOfField,
  STEPS,
  toNewAuction,
  type AuctionFormValues,
} from "./auction-form";
import { PhotosStep } from "./photos-step";
import { PricingStep } from "./pricing-step";
import { ReviewStep } from "./review-step";
import { VehicleStep } from "./vehicle-step";

const LAST = STEPS.length - 1;
const clampStep = (step: number) => Math.min(Math.max(0, step), LAST);
const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

/** The first field path (in step order) with an error, from react-hook-form's nested errors. */
function firstErrorStep(errors: object): number | null {
  const steps = Object.keys(errors).flatMap((key) => {
    const value = (errors as Record<string, unknown>)[key];
    if (value && typeof value === "object" && !("message" in value)) {
      return Object.keys(value).map((child) => stepOfField(`${key}.${child}`));
    }
    return [stepOfField(key)];
  });
  return steps.length ? Math.min(...steps) : null;
}

function PublishError({ error }: { error: Error }) {
  if (error instanceof ApiError && error.code === PlanErrorCode.LimitReached) {
    const details = error.details as PlanLimitReachedDetails | undefined;
    return (
      <Alert role="alert" variant="destructive">
        {error.message}{" "}
        <Link to={details?.upgradePath ?? "/billing"} className="font-medium underline">
          See Plans
        </Link>
      </Alert>
    );
  }
  if (error instanceof ApiError && error.code === CommonErrorCode.ValidationFailed) {
    return (
      <Alert role="alert" variant="destructive">
        Some details need another look. We've marked them on the steps.
      </Alert>
    );
  }
  return (
    <Alert role="alert" variant="destructive">
      {describeError(error)}
    </Alert>
  );
}

/**
 * The create-Auction wizard: Vehicle details, photos, pricing and timing, then review and publish.
 * Each step is validated before moving on (the API's own rules, see `auction-form.ts`), and the whole
 * form is kept as a local draft so the Seller can leave and come back.
 */
export function CreateAuctionWizard({ userId }: { userId: string }) {
  const [initial] = useState(() => loadDraft(userId));
  const form = useForm<AuctionFormValues>({
    resolver: auctionFormResolver,
    mode: "onTouched",
    defaultValues: initial?.values ?? emptyAuctionForm(),
  });
  const [step, setStep] = useState(() => clampStep(initial?.step ?? 0));
  const [savedAt, setSavedAt] = useState<string | null>(initial?.savedAt ?? null);
  const [droppedPhotos, setDroppedPhotos] = useState(initial?.droppedPhotos ?? 0);
  const [uploading, setUploading] = useState(false);
  const [waitForUploads, setWaitForUploads] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const create = useCreateAuction();
  const navigate = useNavigate();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const stepRef = useRef(step);
  const published = useRef(false);

  const save = useCallback(() => {
    if (published.current) return;
    saveDraft(userId, { step: stepRef.current, values: form.getValues() });
    setSavedAt(new Date().toISOString());
  }, [form, userId]);

  // Saves the draft shortly after every change.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = form.subscribe({
      formState: { values: true },
      callback: () => {
        clearTimeout(timer);
        timer = setTimeout(save, 400);
      },
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [form, save]);

  const goTo = (next: number) => {
    const target = clampStep(next);
    stepRef.current = target;
    setStep(target);
    setWaitForUploads(false);
    if (savedAt || form.formState.isDirty) save();
    requestAnimationFrame(() => {
      headingRef.current?.focus();
      headingRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  };

  async function next() {
    if (STEPS[step]?.id === "photos" && uploading) {
      setWaitForUploads(true);
      return;
    }
    const fields = STEPS[step]?.fields as ReadonlyArray<FieldPath<AuctionFormValues>> | undefined;
    if (fields && (await form.trigger([...fields], { shouldFocus: true }))) goTo(step + 1);
  }

  const publish = (event: FormEvent) =>
    form.handleSubmit(
      (values) =>
        create.mutate(toNewAuction(values), {
          onSuccess: (auction) => {
            published.current = true;
            clearDraft(userId);
            void navigate(`/auctions/${auction.id}`, { state: { published: true } });
          },
          onError: (error) => {
            if (!(error instanceof ApiError) || !Array.isArray(error.details)) return;
            const issues = error.details as Array<{ path?: string; message?: string }>;
            const steps: number[] = [];
            for (const issue of issues) {
              if (!issue.path || !issue.message) continue;
              const field = formFieldOf(issue.path);
              const message = issue.path.startsWith("photoIds.")
                ? `Photo ${Number(issue.path.split(".")[1]) + 1}: ${issue.message} Remove it and add it again.`
                : issue.message;
              form.setError(field as FieldPath<AuctionFormValues>, { message });
              steps.push(stepOfField(issue.path));
            }
            if (steps.length) goTo(Math.min(...steps));
          },
        }),
      (errors) => {
        const target = firstErrorStep(errors);
        if (target !== null) goTo(target);
      },
  )(event);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (step < LAST) void next();
    else void publish(event);
  };

  const discard = () => {
    clearDraft(userId);
    form.reset(emptyAuctionForm());
    create.reset();
    setSavedAt(null);
    setDroppedPhotos(0);
    setDiscarding(false);
    stepRef.current = 0;
    setStep(0);
  };

  const current = STEPS[step] ?? STEPS[0];

  return (
    <FormProvider {...form}>
      <div className="grid gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <p role="status" aria-live="polite">
            {savedAt ? `Draft saved on this device at ${time.format(new Date(savedAt))}` : "Your progress is saved on this device as you go."}
          </p>
          {savedAt && (
            <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setDiscarding(true)}>
              Discard draft
            </Button>
          )}
        </div>
        {droppedPhotos > 0 && (
          <Alert role="status">
            {droppedPhotos === 1 ? "1 photo" : `${droppedPhotos} photos`} in your draft expired (uploads are kept for 24 hours).
            Add {droppedPhotos === 1 ? "it" : "them"} again on the photos step.
          </Alert>
        )}

        <nav aria-label="Progress">
          <ol className="grid grid-cols-4 gap-2">
            {STEPS.map((item, index) => {
              const done = index < step;
              const label = `${index + 1}. ${item.title}`;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={index > step}
                    onClick={() => goTo(index)}
                    aria-current={index === step ? "step" : undefined}
                    aria-label={label}
                    className={cn(
                      "flex w-full flex-col gap-1.5 rounded-sm text-left text-xs font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring disabled:cursor-default",
                      index === step ? "text-foreground" : done ? "text-brand-ink" : "text-muted-foreground",
                    )}
                  >
                    <span className={cn("h-1.5 rounded-full", index <= step ? "bg-primary" : "bg-secondary")} />
                    <span className="flex items-center gap-1">
                      {done && <Check className="size-3.5" aria-hidden />}
                      <span className="hidden sm:inline">{label}</span>
                      <span className="sm:hidden">{index + 1}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <form onSubmit={onSubmit} noValidate aria-labelledby="wizard-step-heading" className="grid gap-6">
          <h2 id="wizard-step-heading" ref={headingRef} tabIndex={-1} className="scroll-mt-24 text-xl font-semibold focus:outline-none">
            Step {step + 1} of {STEPS.length}: {current.title}
          </h2>

          {/* Every step stays mounted, so uploads keep going and inputs keep their state while hidden. */}
          <div hidden={current.id !== "vehicle"}>
            <VehicleStep />
          </div>
          <div hidden={current.id !== "photos"}>
            <PhotosStep onBusyChange={setUploading} />
          </div>
          <div hidden={current.id !== "pricing"}>
            <PricingStep />
          </div>
          {current.id === "review" && <ReviewStep goTo={goTo} />}

          {waitForUploads && uploading && <Alert role="status">Wait for your photos to finish uploading.</Alert>}
          {create.error && step === LAST && <PublishError error={create.error} />}

          <div className="flex flex-col-reverse gap-2 border-t pt-5 sm:flex-row sm:justify-between">
            <Button type="button" variant="outline" disabled={step === 0} onClick={() => goTo(step - 1)}>
              Back
            </Button>
            {step < LAST ? (
              <Button type="submit">Next: {STEPS[step + 1]?.title}</Button>
            ) : (
              <Button type="submit" variant="accent" size="lg" disabled={create.isPending}>
                {create.isPending && <LoaderCircle className="animate-spin" aria-hidden />}
                {create.isPending ? "Publishing…" : "Publish Auction"}
              </Button>
            )}
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard this draft?"
        description="Everything you entered here will be cleared. Uploaded photos are not kept."
        confirmLabel="Discard draft"
        onConfirm={discard}
        destructive
      />
    </FormProvider>
  );
}
