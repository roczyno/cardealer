import { LoaderCircle } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { describeError } from "@/api/auth";
import { ApiError } from "@/api/client";
import { useStartConversation } from "@/api/conversations";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NotFoundPage } from "./not-found-page";

/**
 * `/auctions/:id/ask?draft=...` (behind RequireAuth): opens or reuses the user's Conversation with the
 * Seller, then replaces itself with the Conversation (keeping `draft` for the message box).
 */
export function AskSellerPage() {
  const { id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const draft = searchParams.get("draft");
  const navigate = useNavigate();
  const start = useStartConversation();
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (started.current === id) return;
    started.current = id;
    start.mutate(id, {
      onSuccess: (conversation) =>
        void navigate(`/conversations/${conversation.id}${draft ? `?draft=${encodeURIComponent(draft)}` : ""}`, { replace: true }),
    });
  }, [id, draft, navigate, start]);

  const error = start.error;
  if (error instanceof ApiError && error.status === 404) return <NotFoundPage />;

  return (
    <div className="mx-auto grid w-full max-w-xl gap-6 px-4 py-12 sm:py-16">
      {error ? (
        <Alert role="alert" variant="destructive" className="grid gap-3">
          <p>
            {error instanceof ApiError && error.code === "OWN_AUCTION"
              ? "This is your own Auction. Buyers' questions about it appear in your Messages."
              : error instanceof ApiError && error.code === "EMAIL_NOT_VERIFIED"
                ? "Verify your email address to message Sellers."
                : describeError(error)}
          </p>
          <Button variant="outline" className="justify-self-start" asChild>
            <Link to={`/auctions/${id}`}>Back to the Auction</Link>
          </Button>
        </Alert>
      ) : (
        <div className="grid place-items-center py-12 text-muted-foreground" role="status" aria-label="Opening the Conversation">
          <LoaderCircle className="size-6 animate-spin" aria-hidden />
        </div>
      )}
    </div>
  );
}
