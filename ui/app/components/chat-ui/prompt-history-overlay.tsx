"use client";

import { useEffect, useRef } from "react";
import { IconX } from "@tabler/icons-react";
import { t, useLocale } from "../../lib/locale";
import { Button } from "@/components/ui/button";


export type HistoryPrompt = {
  id: string;
  text: string;
};

export default function PromptHistoryOverlay({
  open,
  prompts,
  onJump,
  onClose,
}: {
  open: boolean;
  prompts: HistoryPrompt[];
  onJump: (id: string) => void;
  onClose: () => void;
}) {
  const locale = useLocale();
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="gb-history-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, "chat.promptHistory")}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="gb-history-head select-none">
        <span className="gb-history-title">
          {t(locale, "chat.yourPrompts")}
          <span className="gb-history-count">{prompts.length}</span>
        </span>
        <Button
          ref={closeRef}
          type="button"
          className="gb-history-close"
          onClick={onClose}
          aria-label={t(locale, "chat.closePromptHistory")}
        >
          <IconX size={16} stroke={2} aria-hidden="true" />
        </Button>
      </div>
      <div className="gb-history-list">
        {prompts.length === 0 ? (
          <p className="gb-history-empty">{t(locale, "chat.noPrompts")}</p>
        ) : (
          prompts.map((prompt) => (
            <Button
              key={prompt.id}
              type="button"
              className="gb-history-pill"
              title={prompt.text}
              onClick={() => {
                onJump(prompt.id);
                onClose();
              }}
            >
              <span className="gb-history-pill-text">{prompt.text}</span>
            </Button>
          ))
        )}
      </div>
    </div>
  );
}
