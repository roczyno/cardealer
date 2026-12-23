import { ChevronLeft, ChevronRight, Pause, Play, Star } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFeaturedAuctions } from "@/api/auctions";
import { Button } from "@/components/ui/button";
import { AuctionCard } from "./auction-card";

/** How long each position stays before the carousel moves on by one card. */
const ROTATE_EVERY_MS = 6000;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

/**
 * The home-page carousel of Featured Auctions (Active, by Premium Sellers). It moves on by one card
 * every few seconds, wrapping round at the end, and stops while the pointer or focus is inside it,
 * once the visitor pauses it or swipes the cards, or when they prefer reduced motion. Hidden when
 * nothing is Featured.
 */
export function FeaturedCarousel() {
  const { data } = useFeaturedAuctions();
  const trackRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  const step = useCallback(
    (direction: 1 | -1) => {
      const track = trackRef.current;
      const slide = track?.firstElementChild;
      if (!track || !(slide instanceof HTMLElement)) return;
      const gap = Number.parseFloat(getComputedStyle(track).columnGap) || 0;
      const end = track.scrollWidth - track.clientWidth;
      let left = track.scrollLeft + direction * (slide.offsetWidth + gap);
      if (direction === 1 && track.scrollLeft >= end - 1) left = 0;
      if (direction === -1 && track.scrollLeft <= 1) left = end;
      track.scrollTo({ left, behavior: reducedMotion ? "auto" : "smooth" });
    },
    [reducedMotion],
  );

  const count = data?.items.length ?? 0;
  const rotating = count > 1 && !paused && !hovered && !focused && !reducedMotion;
  useEffect(() => {
    if (!rotating) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") step(1);
    }, ROTATE_EVERY_MS);
    return () => clearInterval(timer);
  }, [rotating, step]);

  if (!data || count === 0) return null;

  return (
    <section
      aria-labelledby="featured-heading"
      aria-roledescription="carousel"
      data-testid="featured"
      className="mx-auto max-w-6xl px-4 pt-10"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <div className="mb-5 flex items-end justify-between gap-4">
        <div>
          <h2 id="featured-heading" className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Star className="size-5 fill-accent text-accent" aria-hidden />
            Featured Auctions
          </h2>
          <p className="text-sm text-muted-foreground">Open now, from Sellers on the Premium Plan.</p>
        </div>
        {count > 1 && (
          <div className="flex shrink-0 gap-2">
            {!reducedMotion && (
              <Button
                variant="outline"
                size="icon"
                onClick={() => setPaused((value) => !value)}
                aria-label={paused ? "Resume rotation" : "Pause rotation"}
              >
                {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
              </Button>
            )}
            {/* Small screens swipe instead. */}
            <Button variant="outline" size="icon" onClick={() => step(-1)} aria-label="Previous Featured Auction" className="max-sm:hidden">
              <ChevronLeft aria-hidden />
            </Button>
            <Button variant="outline" size="icon" onClick={() => step(1)} aria-label="Next Featured Auction" className="max-sm:hidden">
              <ChevronRight aria-hidden />
            </Button>
          </div>
        )}
      </div>
      {/* Slides are groups (the ARIA carousel pattern), so the track is not a list. */}
      <div
        ref={trackRef}
        onTouchStart={() => setPaused(true)}
        aria-live={rotating ? "off" : "polite"}
        className="flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] motion-reduce:scroll-auto [&::-webkit-scrollbar]:hidden"
      >
        {data.items.map((auction, index) => (
          <div
            key={auction.id}
            role="group"
            aria-roledescription="slide"
            aria-label={`${index + 1} of ${count}`}
            className="shrink-0 basis-[85%] snap-start sm:basis-[calc((100%-1rem)/2)] lg:basis-[calc((100%-3rem)/4)]"
          >
            <AuctionCard auction={auction} clockOffset={data.clockOffset} />
          </div>
        ))}
      </div>
    </section>
  );
}
