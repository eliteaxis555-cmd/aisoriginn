import { format, formatDistanceToNowStrict, isToday, isYesterday, parseISO } from "date-fns";

type DateInput = string | Date | number | null | undefined;

function toDate(value: DateInput): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === "number") return new Date(value);
  try {
    return parseISO(value);
  } catch {
    return null;
  }
}

export function formatDate(value: DateInput, pattern = "d MMM yyyy") {
  const date = toDate(value);
  return date ? format(date, pattern) : "—";
}

export function formatDateTime(value: DateInput) {
  const date = toDate(value);
  return date ? format(date, "d MMM yyyy, h:mm a") : "—";
}

export function formatTime(value: DateInput) {
  const date = toDate(value);
  return date ? format(date, "h:mm a") : "—";
}

export function formatDayLabel(value: DateInput) {
  const date = toDate(value);
  if (!date) return "—";
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  return format(date, "d MMM");
}

export function relativeTime(value: DateInput) {
  const date = toDate(value);
  if (!date) return "—";
  return `${formatDistanceToNowStrict(date, { addSuffix: true })}`;
}

/** 74 -> "1m 14s", 3725 -> "1h 2m" */
export function formatDuration(seconds?: number | null) {
  if (seconds == null) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  if (minutes < 60) return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function formatClock(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatNumber(value?: number | null) {
  if (value == null) return "—";
  return new Intl.NumberFormat("en-IN").format(value);
}

export function formatCompact(value?: number | null) {
  if (value == null) return "—";
  return new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function formatCurrency(value?: number | null, currency = "INR", maximumFractionDigits = 0) {
  if (value == null) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits,
    minimumFractionDigits: maximumFractionDigits === 2 ? 2 : 0,
  }).format(value);
}

export function formatPercent(value?: number | null, fractionDigits = 0) {
  if (value == null || Number.isNaN(value)) return "—";
  return `${value.toFixed(fractionDigits)}%`;
}

export function pct(part?: number | null, total?: number | null) {
  if (!total) return 0;
  return ((part ?? 0) / total) * 100;
}

export function formatPhone(phone?: string | null, mask = false) {
  if (!phone) return "—";
  if (mask) {
    if (phone.length <= 4) return "••••";
    return `${phone.slice(0, 3)} •••••• ${phone.slice(-2)}`;
  }
  if (phone.startsWith("+91") && phone.length === 13) {
    return `+91 ${phone.slice(3, 8)} ${phone.slice(8)}`;
  }
  return phone;
}

export function durationParts(seconds?: number | null) {
  const safe = Math.max(0, Math.round(seconds ?? 0));
  return {
    minutes: Math.floor(safe / 60),
    seconds: safe % 60,
  };
}
