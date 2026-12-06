import { isStandardCalendar, type WikiCalendar } from "./wiki-calendar";

// Hilfen für das Monatsraster. Wochentage gibt es nur beim gewöhnlichen Kalender (Montag zuerst).
export const WEEKDAYS_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;
export const WEEKDAYS_LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"] as const;

// 0 = Montag … 6 = Sonntag (auch für Jahre unter 100)
export function weekdayIndex(year: number, month: number, day: number): number {
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return (date.getUTCDay() + 6) % 7;
}

type Day = { year: number; month: number; day: number };

// Fortlaufende Tagesnummer: beim gewöhnlichen Kalender echt (mit Schalttagen), sonst nach den Monaten der Welt
function dayNumber(cal: WikiCalendar, d: Day): number {
  if (isStandardCalendar(cal)) {
    const date = new Date(Date.UTC(2000, d.month - 1, d.day));
    date.setUTCFullYear(d.year);
    return Math.round(date.getTime() / 86_400_000);
  }
  const lengths = cal.months.map((m) => m.days);
  return d.year * lengths.reduce((a, b) => a + b, 0) + lengths.slice(0, d.month - 1).reduce((a, b) => a + b, 0) + d.day;
}

// Wie viele Tage von `from` bis `to` (negativ: `to` liegt davor)
export function dayDiff(cal: WikiCalendar, from: Day, to: Day): number {
  return dayNumber(cal, to) - dayNumber(cal, from);
}

// Ab einer Woche auch in größeren Einheiten: „2 Wochen, 6 Tage“, „261 Jahre, 12 Wochen, 3 Tage“ (volle Jahre nach Datum, Rest in Wochen und Tagen)
export function spanParts(cal: WikiCalendar, a: Day, b: Day): string | null {
  const [from, to] = dayNumber(cal, a) <= dayNumber(cal, b) ? [a, b] : [b, a];
  const total = dayNumber(cal, to) - dayNumber(cal, from);
  if (total < 7) return null;
  let years = to.year - from.year;
  if (to.month < from.month || (to.month === from.month && to.day < from.day)) years--;
  years = Math.max(0, years);
  const rest = years > 0 ? total - (dayNumber(cal, { year: from.year + years, month: from.month, day: from.day }) - dayNumber(cal, from)) : total;
  const weeks = Math.floor(rest / 7);
  const days = rest % 7;
  const parts = [
    years > 0 ? `${years} ${years === 1 ? "Jahr" : "Jahre"}` : "",
    weeks > 0 ? `${weeks} ${weeks === 1 ? "Woche" : "Wochen"}` : "",
    days > 0 ? `${days} ${days === 1 ? "Tag" : "Tage"}` : "",
  ].filter(Boolean);
  return parts.join(", ");
}

// „heute“, „in 4 Tagen“, „vor 2 Tagen“; ab einer Woche mit Jahren und Wochen dahinter: „vor 95658 Tagen (261 Jahre, 12 Wochen, 3 Tage)“
export function relativeDay(cal: WikiCalendar, today: Day, day: Day): string {
  const diff = dayDiff(cal, today, day);
  if (diff === 0) return "heute";
  if (diff === 1) return "morgen";
  if (diff === -1) return "gestern";
  const text = diff > 0 ? `in ${diff} Tagen` : `vor ${-diff} Tagen`;
  const span = spanParts(cal, today, day);
  return span ? `${text} (${span})` : text;
}
