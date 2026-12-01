/** Turns field values into display text (`wfl-format`). */

const DATE_STYLES = ['short', 'medium', 'long', 'full'] as const;
type DateStyle = (typeof DATE_STYLES)[number];

function formatPattern(date: Date, pattern: string, locale: string | undefined): string {
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(date);
  const pad = (n: number) => String(n).padStart(2, '0');
  const tokens: Record<string, () => string> = {
    YYYY: () => String(date.getUTCFullYear()),
    YY: () => pad(date.getUTCFullYear() % 100),
    MMMM: () => part({ month: 'long' }),
    MMM: () => part({ month: 'short' }),
    MM: () => pad(date.getUTCMonth() + 1),
    M: () => String(date.getUTCMonth() + 1),
    DD: () => pad(date.getUTCDate()),
    D: () => String(date.getUTCDate()),
    HH: () => pad(date.getUTCHours()),
    mm: () => pad(date.getUTCMinutes()),
  };
  return pattern.replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|HH|mm/g, (t) => tokens[t]?.() ?? t);
}

/**
 * `number`, `number:2` (fixed decimals), `currency:EUR`, `date:medium` (short, medium, long,
 * full), `date:D MMMM YYYY`, `join: / ` (lists). Dates are formatted in UTC, so a date without a
 * time never shifts by a day. Values that do not fit the format are shown as they are.
 */
export function formatValue(value: unknown, format = '', locale?: string): string {
  if (value === null || value === undefined || value === '') return '';
  const split = format.indexOf(':');
  const kind = (split < 0 ? format : format.slice(0, split)).trim();
  const option = split < 0 ? '' : format.slice(split + 1);
  if (Array.isArray(value)) return value.join(kind === 'join' ? option : ', ');

  try {
    if (kind === 'number' || kind === 'currency') {
      const n = Number(value);
      if (!Number.isFinite(n)) return String(value);
      if (kind === 'currency') {
        const currency = option.trim().toUpperCase();
        // Whole amounts without ".00", like most price designs.
        const digits = Number.isInteger(n) ? { minimumFractionDigits: 0 } : {};
        return new Intl.NumberFormat(locale, { style: 'currency', currency, ...digits }).format(n);
      }
      const digits = option.trim() ? Number(option) : undefined;
      return new Intl.NumberFormat(
        locale,
        digits === undefined
          ? {}
          : { minimumFractionDigits: digits, maximumFractionDigits: digits },
      ).format(n);
    }
    if (kind === 'date') {
      const date = new Date(typeof value === 'number' ? value : Date.parse(String(value)));
      if (Number.isNaN(date.getTime())) return String(value);
      const style = (option.trim() || 'medium') as DateStyle;
      return DATE_STYLES.includes(style)
        ? new Intl.DateTimeFormat(locale, { dateStyle: style, timeZone: 'UTC' }).format(date)
        : formatPattern(date, option.trim(), locale);
    }
  } catch {
    // Unknown currency, invalid locale or number of decimals: show the plain value.
  }
  return String(value);
}
