import type { ConversationAuction } from "@cardealer/contracts";
import { CarFront } from "lucide-react";
import { cn } from "@/lib/utils";

/** The Auction's Cover Photo as a small square, or a car icon when it has none. */
export function AuctionThumbnail({ auction, className }: { auction: ConversationAuction; className?: string }) {
  return auction.coverPhoto ? (
    <img src={auction.coverPhoto.url} alt="" className={cn("size-14 shrink-0 rounded-lg bg-secondary object-cover", className)} />
  ) : (
    <div className={cn("grid size-14 shrink-0 place-items-center rounded-lg bg-secondary text-muted-foreground", className)} aria-hidden>
      <CarFront className="size-6" />
    </div>
  );
}
