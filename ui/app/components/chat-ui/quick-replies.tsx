"use client";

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
  if (items.length === 0) return null;
  return (
    <div data-slot="quick-replies" role="group" aria-label="Respuestas rápidas">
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
