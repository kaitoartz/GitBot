"use client";

import { useEffect, useRef, useState } from "react";
import { t, useLocale } from "../../lib/locale";
import { Button } from "@/components/ui/button";

const TRUNCATE_CHARS = 320;

function truncate(text: string): { value: string; truncated: boolean } {
  if (text.length <= TRUNCATE_CHARS) return { value: text, truncated: false };
  return { value: text.slice(0, TRUNCATE_CHARS) + "…", truncated: true };
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export type ChatToolCardProps = {
  name: string;
  status: "running" | "done" | "error";
  input?: string;
  output?: string;
  defaultOpen?: boolean;
};

export default function ChatToolCard({
  name,
  status,
  input,
  output,
  defaultOpen = false,
}: ChatToolCardProps) {
  const locale = useLocale();
  const statusLabel = {
    running: t(locale, "chat.statusRunning"),
    done: t(locale, "chat.statusDone"),
    error: t(locale, "chat.statusFailed"),
  };
  const [open, setOpen] = useState(defaultOpen);
  const [copied, setCopied] = useState(false);
  const [inputExpanded, setInputExpanded] = useState(false);
  const [outputExpanded, setOutputExpanded] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const inputData = input ?? "";
  const outputData = output ?? "";
  const { value: inputShown, truncated: inputTruncated } = truncate(inputData);
  const { value: outputShown, truncated: outputTruncated } = truncate(outputData);
  const copyTarget = outputData || inputData;

  function handleCopy() {
    if (!copyTarget) return;
    void copyTextSafe(copyTarget).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div
      data-slot="chat-tool-card"
      data-open={open ? "true" : "false"}
      data-status={status}
    >
      <Button
        type="button"
        data-slot="chat-tool-card-trigger"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span data-slot="chat-tool-card-icon" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <rect x="1.5" y="1.5" width="10" height="10" rx="2" stroke="currentColor" strokeWidth="1.4" />
            <path d="M4.5 6.5h4M6.5 4.5v4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </span>
        <span data-slot="chat-tool-card-name">{name}</span>
        <span data-slot="chat-tool-card-status" data-status={status}>
          {statusLabel[status]}
        </span>
        <svg
          data-slot="chat-tool-card-chevron"
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          aria-hidden="true"
        >
          <path d="M3.5 5.25L7 8.75l3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </Button>

      <div data-slot="chat-tool-card-body-wrap">
        <div data-slot="chat-tool-card-body">
          {inputData && (
            <div style={{ marginBottom: outputData ? "10px" : 0 }}>
              <div
                data-slot="chat-tool-card-meta"
                style={{ marginBottom: "4px", fontFamily: "inherit" }}
                >
                  {t(locale, "chat.input")}
                </div>
              <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
                {inputExpanded ? inputData : inputShown}
              </pre>
              {inputTruncated && !inputExpanded && (
                <Button
                  type="button"
                  onClick={() => setInputExpanded(true)}
                  style={{
                    marginTop: "4px",
                    background: "none",
                    border: "none",
                    padding: 0,
                    color: "var(--gb-focus)",
                    font: "inherit",
                    fontSize: "var(--gb-text-xs)",
                    cursor: "pointer",
                  }}
                  >
                    {t(locale, "chat.expand")}
                  </Button>
              )}
            </div>
          )}

          {outputData && (
            <div>
              <div
                data-slot="chat-tool-card-meta"
                style={{ marginBottom: "4px", fontFamily: "inherit" }}
                >
                  {t(locale, "chat.output")}
                </div>
              <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
                {outputExpanded ? outputData : outputShown}
              </pre>
              {outputTruncated && !outputExpanded && (
                <Button
                  type="button"
                  onClick={() => setOutputExpanded(true)}
                  style={{
                    marginTop: "4px",
                    background: "none",
                    border: "none",
                    padding: 0,
                    color: "var(--gb-focus)",
                    font: "inherit",
                    fontSize: "var(--gb-text-xs)",
                    cursor: "pointer",
                  }}
                  >
                    {t(locale, "chat.expand")}
                  </Button>
              )}
            </div>
          )}

          {copyTarget && (
            <div style={{ marginTop: "10px", display: "flex", justifyContent: "flex-end" }}>
              <Button
                type="button"
                data-slot="code-copy"
                data-copied={copied ? "true" : "false"}
                onClick={handleCopy}
                style={{
                  background: "none",
                  border: "1px solid var(--gb-border)",
                  borderRadius: "var(--gb-radius-sm)",
                  padding: "3px 10px",
                  color: "var(--gb-text-muted)",
                  font: "inherit",
                  fontSize: "var(--gb-text-xs)",
                  cursor: "pointer",
                }}
              >
                {copied ? t(locale, "chat.copied") : t(locale, "chat.copy")}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
