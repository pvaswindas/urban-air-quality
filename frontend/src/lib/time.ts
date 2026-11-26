/**
 * Formats an ISO timestamp or HH:MM string into 12-hour local time (e.g. "2:00 PM").
 */
export function format12HourTime(rawTime: string): string {
  const isoMatch = /T(\d{2}):(\d{2})/.exec(rawTime);
  const hhmmMatch = /^(\d{2}):(\d{2})$/.exec(rawTime.trim());
  const match = isoMatch ?? hhmmMatch;
  if (match === null) {
    return rawTime;
  }
  const hour24 = Number(match[1]);
  const minute = match[2];
  if (Number.isNaN(hour24)) {
    return rawTime;
  }
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${minute} ${period}`;
}

/**
 * Formats a start/end timestamp pair as a 12-hour range (e.g. "2:00 PM – 3:00 PM").
 */
export function format12HourRange(startTime: string, endTime: string): string {
  return `${format12HourTime(startTime)} – ${format12HourTime(endTime)}`;
}
