import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

const STARS = [1, 2, 3, 4, 5] as const;

/** A score out of 5 as stars (partly filled for averages). Announced as "4.3 out of 5 stars". */
export function Stars({ score, className }: { score: number; className?: string }) {
  return (
    <span role="img" aria-label={`${formatScore(score)} out of 5 stars`} className={cn("inline-flex gap-0.5", className)}>
      {STARS.map((star) => {
        const fill = Math.max(0, Math.min(1, score - (star - 1)));
        return (
          <span key={star} className="relative inline-block size-[1em]" aria-hidden>
            <Star className="absolute inset-0 size-full text-muted-foreground/40" />
            {fill > 0 && (
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className="size-[1em] fill-brand-yellow text-brand-yellow" />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** An average score to one decimal place: 4.33 -> "4.3", 5 -> "5.0". */
export function formatScore(score: number): string {
  return score.toFixed(1);
}

/**
 * Choosing 1 to 5 stars: a radio group (arrow keys move between stars), labelled "1 star" ... "5 stars".
 */
export function StarInput({
  name,
  value,
  onChange,
  invalid,
  describedBy,
  labelledBy,
}: {
  name: string;
  value: number | undefined;
  onChange: (score: number) => void;
  invalid?: boolean;
  describedBy?: string;
  labelledBy: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      className="flex gap-1"
    >
      {STARS.map((star) => {
        const lit = value !== undefined && star <= value;
        return (
          <label
            key={star}
            className="group relative cursor-pointer rounded-md p-1 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50"
          >
            <input
              type="radio"
              name={name}
              value={star}
              checked={value === star}
              onChange={() => onChange(star)}
              // Invisible but covering the star, so it is what gets clicked or tapped.
              className="absolute inset-0 size-full cursor-pointer opacity-0"
              aria-label={star === 1 ? "1 star" : `${star} stars`}
            />
            <Star
              aria-hidden
              className={cn(
                "size-8 transition-colors",
                lit ? "fill-brand-yellow text-brand-yellow" : "text-muted-foreground/50 group-hover:text-brand-yellow",
              )}
            />
          </label>
        );
      })}
    </div>
  );
}
