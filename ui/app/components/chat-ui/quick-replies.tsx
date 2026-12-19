"use client";

import { t, useLocale } from "../../lib/locale";
import { Button } from "@/components/ui/button";

export type QuickReplyItem = {
  id: string;
  label: string;
  prompt: string;
};

export type QuickRepliesProps = {
  items: QuickReplyItem[];
  onSelect: (prompt: string) => void;
};

export default function QuickReplies({ items, onSelect }: QuickRepliesProps) {
  const locale = useLocale();
  if (items.length === 0) return null;
  return (
    <div data-slot="quick-replies" role="group" aria-label={t(locale, "chat.quickReplies")}>
      {items.map((item) => (
        <Button
          key={item.id}
          type="button"
          data-slot="quick-reply-chip"
          onClick={() => onSelect(item.prompt)}
        >
          {item.label}
        </Button>
      ))}
    </div>
  );
}
