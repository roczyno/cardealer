import type { Photo } from "@cardealer/contracts";
import { CarFront, ChevronLeft, ChevronRight } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** The Auction's photos: one large, arrows and arrow keys to move, thumbnails to jump. */
export function PhotoGallery({ photos, title }: { photos: Photo[]; title: string }) {
  const [index, setIndex] = useState(0);
  const count = photos.length;
  const current = photos[Math.min(index, count - 1)];

  if (!current) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-xl bg-secondary text-muted-foreground" aria-hidden>
        <CarFront className="size-16" />
      </div>
    );
  }

  const show = (next: number) => setIndex((next + count) % count);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft") show(index - 1);
    else if (event.key === "ArrowRight") show(index + 1);
    else return;
    event.preventDefault();
  };

  return (
    <section aria-roledescription="carousel" aria-label="Photos" className="flex flex-col gap-3" onKeyDown={onKeyDown}>
      <div className="relative overflow-hidden rounded-xl bg-secondary">
        <img
          src={current.url}
          alt={`${title}, photo ${index + 1} of ${count}`}
          className="aspect-[4/3] w-full object-contain"
          decoding="async"
        />
        {count > 1 && (
          <>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="absolute top-1/2 left-3 -translate-y-1/2 rounded-full bg-background/90"
              onClick={() => show(index - 1)}
              aria-label="Previous photo"
            >
              <ChevronLeft />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full bg-background/90"
              onClick={() => show(index + 1)}
              aria-label="Next photo"
            >
              <ChevronRight />
            </Button>
            <span className="absolute right-3 bottom-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white" aria-live="polite">
              {index + 1} / {count}
            </span>
          </>
        )}
      </div>
      {count > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Choose a photo">
          {photos.map((photo, position) => (
            <li key={photo.id} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(position)}
                aria-label={`Show photo ${position + 1}`}
                aria-current={position === index}
                className={cn(
                  "block overflow-hidden rounded-md border-2 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
                  position === index ? "border-primary" : "border-transparent opacity-75 hover:opacity-100",
                )}
              >
                <img src={photo.url} alt="" loading="lazy" className="h-16 w-20 bg-secondary object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
