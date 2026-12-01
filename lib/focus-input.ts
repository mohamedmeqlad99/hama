// Typed focus length: whole minutes, Latin or Arabic-Indic digits.
export const MIN_FOCUS_MINUTES = 1, MAX_FOCUS_MINUTES = 180;

/** Parses typed minutes (Arabic or Latin digits); null if not a whole number in range. */
export function parseMinutes(input: string): number | null {
  const latin = input.trim().replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if (!/^\d{1,3}$/.test(latin)) return null;
  const n = Number(latin);
  return n >= MIN_FOCUS_MINUTES && n <= MAX_FOCUS_MINUTES ? n : null;
}
