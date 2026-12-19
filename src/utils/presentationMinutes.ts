export const SLOT_MINUTES = 15;

export const DURATION_OPTIONS = Array.from({ length: 16 }, (_, index) => (index + 1) * 15);

export function formatMinutes(minutes: number) {
  const rounded = Math.max(0, Math.round(minutes));
  if (rounded < 60) return `${rounded}m`;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest ? `${hours}h${rest}m` : `${hours}h`;
}
