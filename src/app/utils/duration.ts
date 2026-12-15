const UNIT_MS = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
} as const;

/**
 * Parses the subset of the `jsonwebtoken` duration format used by the app:
 * a whole number of seconds (`3600`) or a number with a unit (`15m`, `7d`).
 */
export const parseDurationMs = (value: string): number | null => {
  const match = /^(\d+)\s*([smhdw])?$/.exec(value.trim());
  if (!match) return null;

  const amount = Number(match[1]);
  const unit = (match[2] ?? 's') as keyof typeof UNIT_MS;
  const ms = amount * UNIT_MS[unit];
  return ms > 0 ? ms : null;
};
