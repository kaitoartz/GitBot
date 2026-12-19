"use client";

import { t, useLocale } from "../../lib/locale";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface StoppedRunProps {
  secs?: number;
  onRetry?: () => void;
  onDiscard?: () => void;
}

export function StoppedRun({ secs, onRetry, onDiscard }: StoppedRunProps) {
  const locale = useLocale();
  return (
    <div data-slot="stopped-run">
      <Badge variant="secondary" data-slot="stopped-badge">
        {secs != null ? `${t(locale, "chat.stopped")} · ${secs}s` : t(locale, "chat.stopped")}
      </Badge>
      {onRetry && (
        <Button type="button" data-slot="stopped-retry" onClick={onRetry}>
          {t(locale, "chat.tryAgain")}
        </Button>
      )}
      {onDiscard && (
        <Button type="button" data-slot="stopped-discard" onClick={onDiscard}>
          {t(locale, "chat.discard")}
        </Button>
      )}
    </div>
  );
}