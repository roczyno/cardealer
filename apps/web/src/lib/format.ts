const ghs = new Intl.NumberFormat("en-GH", { style: "currency", currency: "GHS", maximumFractionDigits: 0 });

/** An amount in pesewas as Ghana cedis, e.g. 5_000_000 -> "GH₵50,000". Whole cedis only. */
export function formatPesewas(pesewas: number): string {
  return ghs.format(Math.floor(pesewas / 100));
}

const km = new Intl.NumberFormat("en-GH");

export function formatMileage(mileageKm: number): string {
  return `${km.format(mileageKm)} km`;
}

/** Time left as the largest two units: "2d 4h", "3h 12m", "5m 09s", "Ended". */
export function formatTimeLeft(ms: number): string {
  if (ms <= 0) return "Ended";
  const seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
}

/** A whole number typed with optional thousands separators ("84,000"), or null when it isn't one. */
export function parseWhole(text: string): number | null {
  const cleaned = text.replaceAll(/[\s,]/g, "");
  return /^\d+$/.test(cleaned) ? Number(cleaned) : null;
}

/** A message time: the time today, the weekday this week, else the date. */
export function formatMessageTime(iso: string, now = Date.now()): string {
  const date = new Date(iso);
  const age = now - date.getTime();
  if (new Date(now).toDateString() === date.toDateString()) return date.toLocaleTimeString(undefined, { timeStyle: "short" });
  if (age < 6 * 24 * 60 * 60 * 1000) return date.toLocaleDateString(undefined, { weekday: "short" });
  return date.toLocaleDateString(undefined, { dateStyle: "medium" });
}
