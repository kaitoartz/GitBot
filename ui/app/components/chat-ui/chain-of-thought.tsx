"use client";

import { useState } from "react";
import TextShimmer from "./text-shimmer";
import { Button } from "@/components/ui/button";
import { t, useLocale } from "../../lib/locale";

export type CotStep = {
  id: string;
  label: string;
  status: "running" | "done" | "error";
  detail?: string;
};

export type ChainOfThoughtProps = {
  title: string;
  active?: boolean;
  steps: CotStep[];
  defaultOpen?: boolean;
};

export default function ChainOfThought({
  title,
  active = false,
  steps,
  defaultOpen = true,
}: ChainOfThoughtProps) {
  const [open, setOpen] = useState(defaultOpen);
  const locale = useLocale();

  return (
    <div data-slot="chain-of-thought">
      <Button
        type="button"
        data-slot="cot-trigger"
        aria-expanded={open}
        aria-label={`${t(locale, "chat.expand")} ${title}`}
        onClick={() => setOpen((v) => !v)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "6px",
          background: "none",
          border: "none",
          padding: "0 0 6px",
          cursor: "pointer",
          color: "var(--gb-text-muted)",
          font: "inherit",
          fontSize: "var(--gb-text-sm)",
          fontWeight: 600,
          textAlign: "left",
        }}
      >
        {active ? (
          <TextShimmer active>{title}</TextShimmer>
        ) : (
          <span>{title}</span>
        )}
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          style={{
            flexShrink: 0,
            transition: "transform 160ms cubic-bezier(0.2,0.8,0.2,1)",
            transform: open ? "rotate(90deg)" : "rotate(0deg)",
          }}
        >
          <path d="M4 2.5L7.5 6 4 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </Button>

      {open && steps.length > 0 && (
        <div role="list">
          {steps.map((step) => (
            <div
              key={step.id}
              data-slot="cot-step"
              data-status={step.status}
              role="listitem"
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <span data-slot="cot-step-title">{step.label}</span>
                {step.detail && (
                  <div data-slot="cot-step-detail">{step.detail}</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
