import React, { useEffect, useRef } from "react";
import AnimatedActionIcon from "./animated-action-icon";
import { CloseButton } from "./panel-controls";

export function ConfirmDeleteThreadModal({
  title,
  onConfirm,
  onClose,
}: {
  title: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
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
      <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-label="Delete thread" onKeyDown={handleKeyDown} style={{ maxWidth: "420px" }}>
        <div className="modal-head">
          <h2>Delete thread?</h2>
          <CloseButton onClick={onClose} />
        </div>
        <div style={{ padding: "16px 20px", display: "grid", gap: "12px" }}>
          <p style={{ color: "var(--text)", fontSize: "var(--text-sm)", lineHeight: "1.5", margin: 0 }}>
            Delete <strong>{title}</strong>? The agent&apos;s transcript stays on disk.
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "8px" }}>
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              style={{ background: "var(--danger, #ef4444)" }}
              onClick={() => {
                onConfirm();
                onClose();
              }}
            >
              Delete
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
