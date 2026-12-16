"use client";

export function DaySeparator({ day, label, kind }: { day: string; label: string; kind: "today" | "yesterday" | "date" | "none" }) {
  return (
    <div data-slot="day-separator" data-day={kind}>
      <span data-slot="day-label">{label}</span>
    </div>
  );
}