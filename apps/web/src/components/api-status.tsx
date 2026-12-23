import { useApiReadiness } from "@/api/health";
import { cn } from "@/lib/utils";

/** Shows whether the API and its database are reachable, via the generated client. */
export function ApiStatus() {
  const { isPending, isError } = useApiReadiness();
  const state = isPending ? "checking" : isError ? "unavailable" : "operational";
  const label = { checking: "Checking…", unavailable: "Unavailable", operational: "Operational" }[state];

  return (
    <div className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1.5 text-sm shadow-xs">
      <span
        aria-hidden
        className={cn(
          "size-2.5 rounded-full",
          state === "operational" && "bg-brand-teal",
          state === "unavailable" && "bg-destructive",
          state === "checking" && "animate-pulse bg-muted-foreground",
        )}
      />
      <span className="text-muted-foreground">API status:</span>
      <span data-testid="api-status" data-state={state} className="font-medium" role="status">
        {label}
      </span>
    </div>
  );
}
