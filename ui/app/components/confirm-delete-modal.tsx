import React, { useEffect, useRef } from "react";
import { t, useLocale } from "../lib/locale";
import AnimatedActionIcon from "./animated-action-icon";
import { CloseButton } from "./panel-controls";
import { Button } from "@/components/ui/button";

export function ConfirmDeleteThreadModal({
  title,
  onConfirm,
  onClose,
}: {
  title: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const locale = useLocale();
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>("button.btn-primary")?.focus();
  }, []);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <div className="backdrop" aria-hidden="false" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-label={t(locale, "shell.deleteThread")} onKeyDown={handleKeyDown} style={{ maxWidth: "420px" }}>
        <div className="modal-head">
          <h2>{t(locale, "delete.title")}</h2>
          <CloseButton onClick={onClose} />
        </div>
        <div style={{ padding: "16px 20px", display: "grid", gap: "12px" }}>
          <p style={{ color: "var(--text)", fontSize: "var(--text-sm)", lineHeight: "1.5", margin: 0 }}>
            {t(locale, "delete.body")} <strong>{title}</strong>{t(locale, "delete.bodySuffix")}
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "8px" }}>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t(locale, "delete.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                onConfirm();
                onClose();
              }}
            >
              {t(locale, "delete.confirm")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
