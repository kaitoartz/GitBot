"use client";

import { t, useLocale } from "../../lib/locale";

export function DaySeparator({ day, label, kind }: { day: string; label: string; kind: "today" | "yesterday" | "date" | "none" }) {
  const locale = useLocale();
  const displayLabel = kind === "today" ? t(locale, "chat.dayToday") : kind === "yesterday" ? t(locale, "chat.dayYesterday") : label;
  return (
    <div data-slot="day-separator" data-day={kind}>
      <span data-slot="day-label">{displayLabel}</span>
    </div>
  );
}
