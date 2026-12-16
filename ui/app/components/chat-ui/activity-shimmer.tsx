"use client";

import { IconTerminal2 } from "@tabler/icons-react";

import TextShimmer from "./text-shimmer";

export type ToolChip = {
  id: string;
  label: string;
  status?: string;
};

export default function ActivityShimmer({
  label,
  chips = [],
}: {
  label: string;
  chips?: ToolChip[];
}) {
  return (
    <div className="gb-activity" role="status" aria-live="polite">
      <div className="gb-activity-row">
        <span className="gb-dot-grid" aria-hidden="true">
          {Array.from({ length: 9 }).map((_, i) => (
            <span key={i} />
          ))}
        </span>
        <TextShimmer className="gb-activity-label">{label}</TextShimmer>
      </div>
      {chips.length > 0 ? (
        <div className="gb-activity-chips">
          {chips.map((chip) => (
            <span
              key={chip.id}
              className="gb-tool-chip"
              data-status={chip.status ?? "default"}
              title={chip.label}
            >
              <IconTerminal2 size={12} stroke={1.8} aria-hidden="true" />
              <span className="gb-tool-chip-label">{chip.label}</span>
              <span className="gb-tool-status" aria-hidden="true" />
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
