import { REPORT_CATEGORIES, REPORT_DETAILS_MAX, type Auction, type ReportCategory } from "@cardealer/contracts";
import { Flag } from "lucide-react";
import { useId, useState } from "react";
import { Link, useLocation } from "react-router";
import { describeError } from "@/api/auth";
import { useReportAuction } from "@/api/moderation";
import { loginPath } from "@/auth/route-guards";
import { useSession } from "@/auth/session";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

export const reportCategoryLabels: Record<ReportCategory, string> = {
  FRAUD_OR_SCAM: "Fraud or scam",
  MISLEADING_DESCRIPTION: "Misleading description or photos",
  STOLEN_OR_PROHIBITED_VEHICLE: "Stolen or prohibited vehicle",
  DUPLICATE_LISTING: "Duplicate listing",
  OFFENSIVE_CONTENT: "Offensive content",
  OTHER: "Something else",
};

/**
 * "Report this Auction": a reason category and details, sent to the Admins. Hidden for the Seller and
 * for Removed Auctions; visitors are sent to log in first.
 */
export function ReportAuction({ auction }: { auction: Pick<Auction, "id" | "status" | "seller"> }) {
  const session = useSession();
  const location = useLocation();
  const report = useReportAuction(auction.id);
  const categoryId = useId();
  const detailsId = useId();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ReportCategory | "">("");
  const [details, setDetails] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  if (auction.status === "REMOVED" || session.status === "loading") return null;
  if (session.status === "signed-in" && session.user.id === auction.seller.id) return null;

  const trigger =
    session.status === "signed-out" ? (
      <Button variant="link" size="sm" asChild className="px-0 text-muted-foreground">
        <Link to={loginPath(location.pathname)}>
          <Flag aria-hidden />
          Report this Auction
        </Link>
      </Button>
    ) : (
      <Button variant="link" size="sm" className="px-0 text-muted-foreground" onClick={() => setOpen(true)}>
        <Flag aria-hidden />
        Report this Auction
      </Button>
    );

  const submit = () => {
    if (category === "" || details.trim() === "") {
      setProblem("Choose a reason and tell us what is wrong.");
      return;
    }
    setProblem(null);
    report.mutate({ category, details: details.trim() });
  };

  return (
    <>
      {report.isSuccess ? (
        <p role="status" className="text-sm text-muted-foreground">
          Thanks, your Report was sent. Our Admins will review it.
        </p>
      ) : (
        trigger
      )}
      <ConfirmDialog
        open={open && !report.isSuccess}
        onOpenChange={setOpen}
        title="Report this Auction"
        description="Tell CarDealer's Admins what is wrong. The Seller won't see who reported it."
        confirmLabel="Send Report"
        pending={report.isPending}
        onConfirm={submit}
      >
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={categoryId}>Reason</Label>
            <NativeSelect id={categoryId} value={category} onChange={(event) => setCategory(event.target.value as ReportCategory | "")}>
              <option value="">Choose a reason</option>
              {REPORT_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {reportCategoryLabels[value]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={detailsId}>Details</Label>
            <Textarea id={detailsId} value={details} maxLength={REPORT_DETAILS_MAX} onChange={(event) => setDetails(event.target.value)} />
          </div>
          {(problem ?? report.error) && <Alert variant="destructive">{problem ?? describeError(report.error)}</Alert>}
        </div>
      </ConfirmDialog>
    </>
  );
}
