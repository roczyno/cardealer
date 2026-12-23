import type { AuctionFilters } from "@cardealer/contracts";
import { CircleHelp, Plus, X } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  filterChips,
  OPTION_FILTERS,
  RANGE_FILTERS,
  removeChip,
  TEXT_FILTERS,
  type FilterChip,
  type FilterChipId,
  type OptionFilter,
  type RangeFilter,
  type TextFilter,
} from "@/lib/auction-filters";

interface FilterChipsProps {
  filters: AuctionFilters;
  /** Called with the new filters when a chip is edited or removed. */
  onChange: (filters: AuctionFilters) => void;
  /** Parts of a natural-language query that weren't understood: shown, never dropped silently. */
  unrecognized?: string[];
  onDismissUnrecognized?: (part: string) => void;
}

/**
 * The active filters as chips: click one to change it, or its × to remove it. Below them, any words the
 * search didn't understand. Controlled: the owner keeps the filters (e.g. in the URL on the browse page).
 */
export function FilterChips({ filters, onChange, unrecognized = [], onDismissUnrecognized }: FilterChipsProps) {
  const chips = filterChips(filters);
  if (chips.length === 0 && unrecognized.length === 0) return null;

  return (
    <div className="flex flex-col gap-3">
      {chips.length > 0 && (
        <ul aria-label="Filters" className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <li key={chip.id}>
              <Chip chip={chip} filters={filters} onChange={onChange} />
            </li>
          ))}
        </ul>
      )}
      {unrecognized.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="note" aria-label="Not understood">
          <span className="flex items-center gap-1 text-muted-foreground">
            <CircleHelp className="size-4" aria-hidden /> Not understood:
          </span>
          <ul className="flex flex-wrap gap-2">
            {unrecognized.map((part) => (
              <li
                key={part}
                className="flex items-center gap-1 rounded-full border border-dashed border-amber-500/60 bg-amber-50 py-1 pr-1 pl-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <span>{part}</span>
                {onDismissUnrecognized && (
                  <button
                    type="button"
                    onClick={() => onDismissUnrecognized(part)}
                    aria-label={`Dismiss “${part}”`}
                    className="rounded-full p-0.5 hover:bg-amber-200/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <span className="text-xs text-muted-foreground">Try other words, or set these with the filters.</span>
        </div>
      )}
    </div>
  );
}

function Chip({ chip, filters, onChange }: { chip: FilterChip; filters: AuctionFilters; onChange: FilterChipsProps["onChange"] }) {
  const [open, setOpen] = useState(false);
  const apply = (next: AuctionFilters) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <div className="flex items-center rounded-full border bg-card text-sm shadow-xs">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Change filter: ${chip.label}`}
            className="rounded-l-full py-1 pr-1 pl-3 hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {chip.label}
          </button>
        </PopoverTrigger>
        <PopoverContent>
          <ChipEditor id={chip.id} filters={filters} onApply={apply} onCancel={() => setOpen(false)} />
        </PopoverContent>
      </Popover>
      <button
        type="button"
        onClick={() => onChange(removeChip(filters, chip.id))}
        aria-label={`Remove filter: ${chip.label}`}
        className="mr-1 rounded-full p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}

interface EditorProps<Id extends FilterChipId> {
  id: Id;
  filters: AuctionFilters;
  onApply: (filters: AuctionFilters) => void;
  onCancel: () => void;
}

/** The filters "Add filter" offers, in menu order (words to search for have their own box). */
const ADDABLE: Array<{ id: Exclude<FilterChipId, "q">; name: string }> = [
  { id: "make", name: TEXT_FILTERS.make },
  { id: "model", name: TEXT_FILTERS.model },
  { id: "price", name: RANGE_FILTERS.price.name },
  { id: "year", name: RANGE_FILTERS.year.name },
  { id: "mileage", name: RANGE_FILTERS.mileage.name },
  { id: "bodyType", name: OPTION_FILTERS.bodyType.name },
  { id: "transmission", name: OPTION_FILTERS.transmission.name },
  { id: "fuelType", name: OPTION_FILTERS.fuelType.name },
  { id: "region", name: OPTION_FILTERS.region.name },
  { id: "status", name: OPTION_FILTERS.status.name },
  { id: "ending", name: "Ending" },
];

/**
 * "Add filter": pick a filter the object doesn't set yet, then edit it as its chip would. Controlled,
 * like `FilterChips`: `onChange` receives the new filters.
 */
export function AddFilter({ filters, onChange }: { filters: AuctionFilters; onChange: (filters: AuctionFilters) => void }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FilterChipId | null>(null);
  const set = new Set(filterChips(filters).map((chip) => chip.id));
  const choices = ADDABLE.filter((choice) => !set.has(choice.id));
  if (choices.length === 0) return null;

  const close = () => {
    setOpen(false);
    setEditing(null);
  };
  return (
    <Popover open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="rounded-full">
          <Plus aria-hidden />
          Add filter
        </Button>
      </PopoverTrigger>
      <PopoverContent>
        {editing ? (
          <ChipEditor
            id={editing}
            filters={filters}
            onApply={(next) => {
              onChange(next);
              close();
            }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <div className="flex flex-col gap-2">
            <p className="font-medium">Filter by</p>
            <ul className="grid grid-cols-2 gap-1" aria-label="Filters you can add">
              {choices.map((choice) => (
                <li key={choice.id}>
                  <Button type="button" variant="ghost" size="sm" className="w-full justify-start" onClick={() => setEditing(choice.id)}>
                    {choice.name}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ChipEditor(props: EditorProps<FilterChipId>) {
  const { id } = props;
  if (id === "ending") return <EndingEditor {...props} id="ending" />;
  if (id in RANGE_FILTERS) return <RangeEditor {...props} id={id as RangeFilter} />;
  if (id in OPTION_FILTERS) return <OptionsEditor {...props} id={id as OptionFilter} />;
  return <TextEditor {...props} id={id as TextFilter} />;
}

function EditorForm({ title, onSubmit, onCancel, children }: { title: string; onSubmit: () => void; onCancel: () => void; children: ReactNode }) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-label={title}>
      <p className="font-medium">{title}</p>
      {children}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm">
          Apply
        </Button>
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-1 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

function TextEditor({ id, filters, onApply, onCancel }: EditorProps<TextFilter>) {
  const [value, setValue] = useState(filters[id] ?? "");
  const submit = () => {
    const trimmed = value.trim();
    onApply(trimmed ? { ...filters, [id]: trimmed } : removeChip(filters, id));
  };
  return (
    <EditorForm title={TEXT_FILTERS[id]} onSubmit={submit} onCancel={onCancel}>
      <Field label={id === "q" ? "Words to look for in the listing" : `Exact ${TEXT_FILTERS[id].toLowerCase()}, any case`}>
        {(inputId) => <Input id={inputId} value={value} maxLength={id === "q" ? 200 : 60} onChange={(e) => setValue(e.target.value)} autoFocus />}
      </Field>
    </EditorForm>
  );
}

function RangeEditor({ id, filters, onApply, onCancel }: EditorProps<RangeFilter>) {
  const { name, min, max, unit } = RANGE_FILTERS[id];
  // Prices are pesewas in the filters but edited as whole cedis.
  const scale = id === "price" ? 100 : 1;
  const show = (value: number | undefined) => (value === undefined ? "" : String(Math.round(value / scale)));
  const [from, setFrom] = useState(show(filters[min]));
  const [to, setTo] = useState(show(filters[max]));
  const read = (value: string) => (value.trim() === "" ? undefined : Math.max(0, Math.round(Number(value))) * scale);

  const submit = () => {
    const next = removeChip(filters, id);
    const low = read(from);
    const high = read(to);
    if (low !== undefined && !Number.isNaN(low)) next[min] = low;
    if (high !== undefined && !Number.isNaN(high)) next[max] = high;
    onApply(next);
  };
  const suffix = unit ? ` (${unit})` : "";
  return (
    <EditorForm title={name} onSubmit={submit} onCancel={onCancel}>
      <div className="flex gap-2">
        <Field label={`From${suffix}`}>
          {(inputId) => <Input id={inputId} type="number" inputMode="numeric" min={0} value={from} onChange={(e) => setFrom(e.target.value)} autoFocus />}
        </Field>
        <Field label={`To${suffix}`}>
          {(inputId) => <Input id={inputId} type="number" inputMode="numeric" min={0} value={to} onChange={(e) => setTo(e.target.value)} />}
        </Field>
      </div>
    </EditorForm>
  );
}

function OptionsEditor({ id, filters, onApply, onCancel }: EditorProps<OptionFilter>) {
  const { name, options, label } = OPTION_FILTERS[id];
  const [selected, setSelected] = useState<string[]>(filters[id] ?? []);
  const toggle = (option: string) =>
    setSelected((current) => (current.includes(option) ? current.filter((value) => value !== option) : [...current, option]));
  const submit = () => {
    const values = options.filter((option) => selected.includes(option));
    onApply(values.length ? { ...filters, [id]: values } : removeChip(filters, id));
  };
  return (
    <EditorForm title={name} onSubmit={submit} onCancel={onCancel}>
      <fieldset className="grid max-h-60 grid-cols-2 gap-x-3 gap-y-2 overflow-y-auto">
        <legend className="sr-only">{name}: any of</legend>
        {options.map((option) => (
          <label key={option} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={selected.includes(option)} onChange={() => toggle(option)} className="size-4 accent-primary" />
            {label(option)}
          </label>
        ))}
      </fieldset>
    </EditorForm>
  );
}

/** `yyyy-mm-dd` of an instant in the browser's time zone, for a date input. */
const toDateInput = (iso: string | undefined) => {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
/** The first or last instant of a date-input day, in the browser's time zone. */
const fromDateInput = (value: string, edge: "start" | "end") => {
  if (!value) return undefined;
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  const date = edge === "start" ? new Date(year, month - 1, day) : new Date(year, month - 1, day, 23, 59, 59, 999);
  return date.toISOString();
};

function EndingEditor({ filters, onApply, onCancel }: EditorProps<"ending">) {
  const [from, setFrom] = useState(toDateInput(filters.endsFrom));
  const [by, setBy] = useState(toDateInput(filters.endsBy));
  const submit = () => {
    const next = removeChip(filters, "ending");
    const endsFrom = fromDateInput(from, "start");
    const endsBy = fromDateInput(by, "end");
    if (endsFrom) next.endsFrom = endsFrom;
    if (endsBy) next.endsBy = endsBy;
    onApply(next);
  };
  return (
    <EditorForm title="Ending" onSubmit={submit} onCancel={onCancel}>
      <div className="flex gap-2">
        <Field label="From">{(inputId) => <Input id={inputId} type="date" value={from} onChange={(e) => setFrom(e.target.value)} autoFocus />}</Field>
        <Field label="By">{(inputId) => <Input id={inputId} type="date" value={by} onChange={(e) => setBy(e.target.value)} />}</Field>
      </div>
    </EditorForm>
  );
}
