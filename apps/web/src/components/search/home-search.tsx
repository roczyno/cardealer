import { Search } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * The home hero's search: sends the words to the browse page (`/auctions?q=...`), where the results,
 * filters and natural-language search live.
 */
export function HomeSearch() {
  const [text, setText] = useState("");
  const navigate = useNavigate();
  const inputId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const q = text.trim();
    void navigate(q ? `/auctions?${new URLSearchParams({ q }).toString()}` : "/auctions");
  };
  return (
    <form role="search" aria-label="Search cars" onSubmit={submit} className="flex w-full max-w-2xl gap-2">
      <label htmlFor={inputId} className="sr-only">
        Search cars
      </label>
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id={inputId}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={200}
          placeholder="Search by make, model or keywords"
          className="h-12 bg-card pl-9 text-base"
        />
      </div>
      <Button type="submit" size="lg" className="h-12">
        Search
      </Button>
    </form>
  );
}
