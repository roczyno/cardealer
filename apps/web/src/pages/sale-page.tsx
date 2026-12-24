import {
  MarkFellThroughRequestSchema,
  SALE_REASON_MAX_LENGTH,
  type MarkFellThroughRequest,
  type Sale,
  type SaleParty,
} from "@cardealer/contracts";
import { zodResolver } from "@hookform/resolvers/zod";
import { CarFront, CircleCheck, Circle, LoaderCircle, MessageCircle, Phone } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useParams } from "react-router";
import { describeError } from "@/api/auth";
import { ApiError } from "@/api/client";
import { useInbox } from "@/api/conversations";
import { useConfirmSale, useMarkSaleFellThrough, useSale } from "@/api/sales";
import { AccountSection } from "@/components/account/account-section";
import { SaleRatings } from "@/components/ratings/sale-ratings";
import { counterpartOf, SaleStatusBadge, selfOf } from "@/components/sales/sale-status";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { formatPesewas } from "@/lib/format";
import { NotFoundPage } from "./not-found-page";

const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

function SaleHeader({ sale }: { sale: Sale }) {
  const { vehicle, coverPhoto } = sale.auction;
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      {coverPhoto ? (
        <img src={coverPhoto.url} alt="" className="aspect-[4/3] w-full rounded-xl bg-secondary object-cover sm:w-48" />
      ) : (
        <div className="grid aspect-[4/3] w-full place-items-center rounded-xl bg-secondary text-muted-foreground sm:w-48" aria-hidden>
          <CarFront className="size-10" />
        </div>
      )}
      <div className="grid gap-2">
        <p className="text-sm text-muted-foreground">{sale.role === "SELLER" ? "You sold" : "You won"}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{sale.auction.title}</h1>
        <p className="text-sm text-muted-foreground">
          {vehicle.year} {vehicle.make} {vehicle.model} ·{" "}
          <Link to={`/auctions/${sale.auction.id}`} className="underline underline-offset-4">
            View the Auction
          </Link>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xl font-semibold" aria-label="Winning amount">
            {formatPesewas(sale.amount)}
          </span>
          <SaleStatusBadge status={sale.status} />
        </div>
      </div>
    </div>
  );
}

/** A link to the Conversation between the two parties (opened with the Sale), once it exists. */
function MessageLink({ sale }: { sale: Sale }) {
  const counterpart = counterpartOf(sale);
  const inbox = useInbox(sale.auction.id);
  const conversation = inbox.data?.groups
    .flatMap((group) => group.conversations)
    .find((candidate) => candidate.otherParty.id === counterpart.id);
  if (!conversation) return null;
  return (
    <Button variant="outline" className="justify-self-start" asChild>
      <Link to={`/conversations/${conversation.id}`}>
        <MessageCircle aria-hidden />
        Message {counterpart.displayName}
      </Link>
    </Button>
  );
}

function Contact({ sale }: { sale: Sale }) {
  const counterpart = counterpartOf(sale);
  const who = sale.role === "SELLER" ? "The Winner" : "The Seller";
  return (
    <>
      <dl className="grid gap-3 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="text-muted-foreground">{who}</dt>
        <dd className="font-medium">
          <Link to={`/users/${counterpart.id}`} className="underline-offset-4 hover:underline">
            {counterpart.name}
          </Link>
        </dd>
        <dt className="text-muted-foreground">Phone</dt>
        <dd>
          {counterpart.phone ? (
            <a href={`tel:${counterpart.phone}`} className="inline-flex items-center gap-2 font-medium underline underline-offset-4">
              <Phone className="size-4" aria-hidden />
              {counterpart.phone}
            </a>
          ) : (
            <span className="text-muted-foreground">Hasn't added a phone number</span>
          )}
        </dd>
      </dl>
      <MessageLink sale={sale} />
    </>
  );
}

function Confirmation({ label, party }: { label: string; party: SaleParty }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm">
      <span className="flex items-center gap-2 font-medium">
        {party.confirmedAt ? (
          <CircleCheck className="size-4 text-brand-ink" aria-hidden />
        ) : (
          <Circle className="size-4 text-muted-foreground" aria-hidden />
        )}
        {label}
      </span>
      <span className="text-muted-foreground">
        {party.confirmedAt ? `Confirmed ${formatDate(party.confirmedAt)}` : "Not confirmed yet"}
      </span>
    </li>
  );
}

function FellThroughForm({ sale, onCancel }: { sale: Sale; onCancel: () => void }) {
  const markFellThrough = useMarkSaleFellThrough(sale.id);
  const form = useForm<MarkFellThroughRequest>({
    resolver: zodResolver(MarkFellThroughRequestSchema),
    mode: "onTouched",
    defaultValues: { reason: "" },
  });
  const onSubmit = form.handleSubmit((values) => markFellThrough.mutate(values));
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 rounded-lg border p-4">
      <FormField
        id="fell-through-reason"
        label="Why didn't it go ahead?"
        hint={`The other party will see this. Up to ${SALE_REASON_MAX_LENGTH} characters.`}
        error={form.formState.errors.reason?.message}
      >
        {(control) => (
          <textarea
            {...control}
            rows={3}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive sm:text-sm"
            {...form.register("reason")}
          />
        )}
      </FormField>
      {markFellThrough.isError && (
        <Alert role="alert" variant="destructive">
          {describeError(markFellThrough.error)}
        </Alert>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="bg-destructive text-primary-foreground hover:bg-destructive/90" disabled={markFellThrough.isPending}>
          {markFellThrough.isPending ? "Saving…" : "Mark Fell Through"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">This is final: a Sale that Fell Through can't be reopened.</p>
    </form>
  );
}

function Outcome({ sale }: { sale: Sale }) {
  const confirm = useConfirmSale(sale.id);
  const [reporting, setReporting] = useState(false);
  const self = selfOf(sale);
  const sellerLabel = sale.role === "SELLER" ? "You (Seller)" : `${sale.seller.displayName} (Seller)`;
  const winnerLabel = sale.role === "WINNER" ? "You (Winner)" : `${sale.winner.displayName} (Winner)`;

  return (
    <div className="grid gap-4">
      {sale.status === "COMPLETED" && (
        <Alert role="status">Both of you confirmed this Sale went through. It is Completed.</Alert>
      )}
      {sale.status === "FELL_THROUGH" && sale.fellThrough && (
        <Alert role="status" className="grid gap-1">
          <p>
            {sale.fellThrough.by === sale.role ? "You" : sale.fellThrough.by === "SELLER" ? "The Seller" : "The Winner"} marked
            this Sale Fell Through{sale.resolvedAt ? ` on ${formatDate(sale.resolvedAt)}` : ""}.
          </p>
          <p className="text-muted-foreground">“{sale.fellThrough.reason}”</p>
        </Alert>
      )}

      <ul className="grid gap-2" aria-label="Confirmations">
        <Confirmation label={sellerLabel} party={sale.seller} />
        <Confirmation label={winnerLabel} party={sale.winner} />
      </ul>

      {sale.status === "PENDING" && (
        <>
          {confirm.isError && !(confirm.error instanceof ApiError && confirm.error.status === 409) && (
            <Alert role="alert" variant="destructive">
              {describeError(confirm.error)}
            </Alert>
          )}
          {reporting ? (
            <FellThroughForm sale={sale} onCancel={() => setReporting(false)} />
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setReporting(true)}>
                It fell through
              </Button>
              {!self.confirmedAt && (
                <Button disabled={confirm.isPending} onClick={() => confirm.mutate()}>
                  {confirm.isPending ? "Confirming…" : "Confirm the Sale went through"}
                </Button>
              )}
            </div>
          )}
          {self.confirmedAt && (
            <p className="text-sm text-muted-foreground">
              You've confirmed. It becomes Completed once {sale.role === "SELLER" ? "the Winner" : "the Seller"} confirms too.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** One Sale, for its two parties (behind RequireAuth): contact details and the outcome. */
export function SalePage() {
  const { id = "" } = useParams();
  const sale = useSale(id);

  if (sale.isError && sale.error instanceof ApiError && sale.error.status === 404) return <NotFoundPage />;

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6 px-4 py-12 sm:py-16">
      <Link to="/sales" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← Your Sales
      </Link>
      {sale.isPending ? (
        <div className="grid place-items-center py-12 text-muted-foreground" role="status" aria-label="Loading the Sale">
          <LoaderCircle className="size-6 animate-spin" aria-hidden />
        </div>
      ) : sale.isError ? (
        <Alert role="alert" variant="destructive" className="grid gap-3">
          <p>We couldn't load this Sale. {describeError(sale.error)}</p>
          <Button variant="outline" className="justify-self-start" onClick={() => void sale.refetch()}>
            Try again
          </Button>
        </Alert>
      ) : (
        <>
          <SaleHeader sale={sale.data} />
          <AccountSection
            id="contact"
            title="Contact"
            description="Arrange payment and collection directly. CarDealer never handles the money for the car."
          >
            <Contact sale={sale.data} />
          </AccountSection>
          <AccountSection
            id="outcome"
            title="Outcome"
            description="Confirm once the car and the money have changed hands. The Sale is Completed when you both have."
          >
            <Outcome sale={sale.data} />
          </AccountSection>
          {sale.data.status === "COMPLETED" && (
            <AccountSection
              id="ratings"
              title="Ratings"
              description="Rate each other within 30 days of the Sale being Completed. Ratings build your Reputation."
            >
              <SaleRatings sale={sale.data} />
            </AccountSection>
          )}
        </>
      )}
    </div>
  );
}
