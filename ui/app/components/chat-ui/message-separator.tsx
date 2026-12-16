"use client";

export function formatDayLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

  if (startOfDay >= startOfToday) return "Hoy";
  if (startOfDay >= startOfYesterday) return "Ayer";

  return d.toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" });
}

export type MessageSeparatorProps = {
  label: string;
};

export default function MessageSeparator({ label }: MessageSeparatorProps) {
  return (
    <div data-slot="message-separator" role="separator" aria-label={label}>
      <span data-slot="message-separator-label">{label}</span>
    </div>
  );
}
