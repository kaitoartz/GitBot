"use client";

export interface StoppedRunProps {
  secs?: number;
  onRetry?: () => void;
  onDiscard?: () => void;
}

export function StoppedRun({ secs, onRetry, onDiscard }: StoppedRunProps) {
  return (
    <div data-slot="stopped-run">
      <span data-slot="stopped-badge">
        {secs != null ? `Detenido · ${secs}s` : "Detenido"}
      </span>
      {onRetry && (
        <button type="button" data-slot="stopped-retry" onClick={onRetry}>
          Reintentar
        </button>
      )}
      {onDiscard && (
        <button type="button" data-slot="stopped-discard" onClick={onDiscard}>
          Descartar
        </button>
      )}
    </div>
  );
}