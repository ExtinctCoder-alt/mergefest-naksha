import { isClosedAt, type Closure } from './closures.ts';
import type { Holiday } from './holidays.ts';
import { getOpeningStatus, parseOpeningHours } from './opening-hours.ts';

export interface PlaceStatus {
  state: 'open' | 'closed' | 'unsure';
  text: string;
}

/**
 * The line that says whether a place is open at `now`: a closure wins over its
 * opening hours. Undefined when there is neither.
 */
export function placeStatus(
  raw: string | undefined,
  closures: Closure[],
  now: Date,
  holidays: Holiday[],
  isCustomTime = false,
): PlaceStatus | undefined {
  if (isClosedAt(closures, now.getTime())) {
    return { state: 'closed', text: isCustomTime ? 'Closed at selected time' : 'Closed now' };
  }
  const schedule = raw && parseOpeningHours(raw);
  if (!schedule) return undefined;
  const { isOpen, isUnsure, text } = getOpeningStatus(schedule, now, holidays, isCustomTime);
  return { state: isUnsure ? 'unsure' : isOpen ? 'open' : 'closed', text };
}
