import { Link } from "react-router";
import { useMyPlan } from "@/api/plans";
import { useSession } from "@/auth/session";
import { CreateAuctionWizard } from "@/components/sell/create-auction-wizard";
import { Alert } from "@/components/ui/alert";

const planName = (plan: string) => plan.charAt(0) + plan.slice(1).toLowerCase();

/** Warns up front when the Seller's Plan has no Auction place free (the API refuses on publish). */
function PlanLimitNotice() {
  const { data } = useMyPlan();
  if (!data || data.auctionLimit === null || data.auctionsInUse < data.auctionLimit) return null;
  return (
    <Alert role="note">
      Your {planName(data.plan)} Plan allows {data.auctionLimit === 1 ? "1 open Auction" : `${data.auctionLimit} open Auctions`} at a
      time, and you have {data.auctionsInUse}. You can prepare this listing now and publish it once one ends, or{" "}
      <Link to="/billing" className="font-medium underline">
        upgrade your Plan
      </Link>
      .
    </Alert>
  );
}

/** `/sell`: the create-Auction wizard, for Verified Users. */
export function SellPage() {
  const session = useSession();
  if (session.status !== "signed-in") return null;

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Sell your car</h1>
        <p className="text-muted-foreground">Four short steps. Buyers see your listing the moment you publish (or when you schedule it).</p>
      </header>
      {session.user.verified ? (
        <>
          <PlanLimitNotice />
          <CreateAuctionWizard userId={session.user.id} />
        </>
      ) : (
        <Alert role="alert" variant="destructive">
          Only Verified Users can sell. Open the link we emailed you, or{" "}
          <Link to="/account" className="font-medium underline">
            send a new one from your account
          </Link>
          .
        </Alert>
      )}
    </section>
  );
}
