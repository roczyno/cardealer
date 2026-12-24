import { MessageCircle } from "lucide-react";
import { Link } from "react-router";
import { useSession } from "@/auth/session";
import { Button } from "@/components/ui/button";

/** Where "Ask the Seller" goes: opens (or reuses) the Conversation, then shows it with `draft` in the box. */
export function askSellerPath(auctionId: string, draft?: string): string {
  return `/auctions/${auctionId}/ask${draft ? `?draft=${encodeURIComponent(draft)}` : ""}`;
}

/**
 * "Ask the Seller" (spec 3.2) for an Auction page. Self-contained: drop it next to the Seller card
 * with the Auction's id and Seller id. Hidden for the Seller themselves. Visitors are sent to log in
 * first and come back to the Conversation. `draft` pre-fills the message box (e.g. Ask about this car's unanswered
 * question).
 */
export function AskSellerButton({
  auctionId,
  sellerId,
  draft,
  className,
  variant = "outline",
}: {
  auctionId: string;
  sellerId: string;
  draft?: string;
  className?: string;
  variant?: "default" | "outline" | "accent" | "ghost" | "link";
}) {
  const session = useSession();
  if (session.status === "signed-in" && session.user.id === sellerId) return null;
  return (
    <Button variant={variant} className={className} asChild>
      <Link to={askSellerPath(auctionId, draft)}>
        <MessageCircle aria-hidden />
        Ask the Seller
      </Link>
    </Button>
  );
}
