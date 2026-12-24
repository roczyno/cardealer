/** Shows a stored Ghana number (`+233241234567`) the way people write it locally: `024 123 4567`. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const match = /^\+233(\d{2})(\d{3})(\d{4})$/.exec(phone);
  return match ? `0${match[1]} ${match[2]} ${match[3]}` : phone;
}
