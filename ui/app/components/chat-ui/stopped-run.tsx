"use client";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface StoppedRunProps {
  secs?: number;
  onRetry?: () => void;
  onDiscard?: () => void;
}

export function StoppedRun({ secs, onRetry, onDiscard }: StoppedRunProps) {
  return (
    <div data-slot="stopped-run">
      <Badge variant="secondary" data-slot="stopped-badge">
        {secs != null ? `Detenido · ${secs}s` : "Detenido"}
      </Badge>
      {onRetry && (
        <Button type="button" data-slot="stopped-retry" onClick={onRetry}>
          Reintentar
        </Button>
      )}
      {onDiscard && (
        <Button type="button" data-slot="stopped-discard" onClick={onDiscard}>
          Descartar
        </Button>
      )}
    </div>
  );
}