import { AiErrorCode, MAX_SEARCH_QUERY_LENGTH, type AiQuotaExceededDetails, type SearchInterpretation } from "@cardealer/contracts";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { isAiUnavailableError, useAiFeatureAvailable } from "@/api/ai";
import { ApiError } from "@/api/client";
import { useInterpretSearch } from "@/api/search";
import { useSession } from "@/auth/session";
import { loginPath } from "@/auth/route-guards";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface NaturalLanguageSearchBoxProps {
  /** Receives how the query was understood: show its filters as chips and run them with `GET /auctions`. */
  onInterpreted: (interpretation: SearchInterpretation) => void;
  defaultQuery?: string;
  className?: string;
}

/**
 * "Search in your own words": sends the query to natural-language search and hands back the filters.
 * Renders nothing while the AI feature is unavailable, or once a request says AI is down, so the page
 * works the same without it. Signed-out visitors are sent to log in first (each search is an AI request).
 */
export function NaturalLanguageSearchBox({ onInterpreted, defaultQuery = "", className }: NaturalLanguageSearchBoxProps) {
  const available = useAiFeatureAvailable("NATURAL_LANGUAGE_SEARCH");
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const interpret = useInterpretSearch();
  const [query, setQuery] = useState(defaultQuery);
  const inputId = useId();
  const hintId = useId();

  if (!available || isAiUnavailableError(interpret.error)) return null;

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || interpret.isPending || session.status === "loading") return;
    if (session.status === "signed-out") {
      void navigate(loginPath(location.pathname + location.search));
      return;
    }
    interpret.mutate(trimmed, { onSuccess: onInterpreted });
  }

  const quota =
    interpret.error instanceof ApiError && interpret.error.code === AiErrorCode.QuotaExceeded
      ? (interpret.error.details as AiQuotaExceededDetails | undefined)
      : undefined;

  return (
    <form role="search" onSubmit={submit} className={cn("flex w-full flex-col gap-2", className)}>
      <label htmlFor={inputId} className="flex items-center gap-1.5 text-sm font-medium">
        <Sparkles className="size-4 text-brand-ink" aria-hidden />
        Search in your own words
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={inputId}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={MAX_SEARCH_QUERY_LENGTH}
          placeholder="e.g. automatic SUV under 80k near Accra ending this week"
          aria-describedby={hintId}
          className="h-11 bg-card"
        />
        <Button type="submit" size="lg" disabled={interpret.isPending || !query.trim()}>
          {interpret.isPending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
          {interpret.isPending ? "Understanding…" : "Search"}
        </Button>
      </div>
      <p id={hintId} className="text-xs text-muted-foreground">
        We turn your words into filters you can check and change. Each search uses one AI request.
      </p>
      {interpret.error && (
        <Alert variant="destructive">
          {interpret.error.message}
          {quota && (
            <>
              {" "}
              <Link to={quota.upgradePath} className="font-medium underline">
                See Plans
              </Link>
            </>
          )}
        </Alert>
      )}
    </form>
  );
}
