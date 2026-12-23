import type { AuctionFilters, AuctionSort, SearchInterpretation } from "@cardealer/contracts";
import { useCallback, useState } from "react";

export interface SearchInterpretationState {
  /** What the buyer typed, as interpreted. */
  query: string;
  filters: AuctionFilters;
  sort: AuctionSort | null;
  unrecognized: string[];
}

/**
 * Holds a natural-language search's result while the buyer edits it: wire `onInterpreted` to
 * `NaturalLanguageSearchBox` and `filters` / `setFilters` / `unrecognized` to `FilterChips`. The browse
 * page (#25) can instead keep the filters in its URL and only use the box and chips.
 */
export function useSearchInterpretation() {
  const [state, setState] = useState<SearchInterpretationState | null>(null);

  const onInterpreted = useCallback(({ query, filters, sort, unrecognized }: SearchInterpretation) => {
    setState({ query, filters, sort, unrecognized });
  }, []);
  const setFilters = useCallback((filters: AuctionFilters) => setState((s) => (s ? { ...s, filters } : s)), []);
  const dismissUnrecognized = useCallback(
    (part: string) => setState((s) => (s ? { ...s, unrecognized: s.unrecognized.filter((p) => p !== part) } : s)),
    [],
  );
  const clear = useCallback(() => setState(null), []);

  return { interpretation: state, onInterpreted, setFilters, dismissUnrecognized, clear };
}
