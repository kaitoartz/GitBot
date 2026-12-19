"use client";

import { useEffect } from "react";
import { IconCircleCheck, IconShieldCheck } from "@tabler/icons-react";
import { t, useLocale } from "../../lib/locale";
import { Button } from "@/components/ui/button";


export default function PlanApprovalCard({
  title,
  description,
  todos,
  onApprove,
  onDeny,
  onApproveAll,
  onView,
}: {
  title: string;
  description?: string;
  todos?: string[];
  onApprove: () => void;
  onDeny: () => void;
  onApproveAll?: () => void;
  onView?: () => void;
}) {
  const locale = useLocale();
  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      if ((ev.metaKey || ev.ctrlKey) && ev.key === "Enter") {
        ev.preventDefault();
        onApprove();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onApprove]);

  return (
    <div className="gb-plan-card" role="group" aria-label={title}>
      <div className="gb-plan-head">
        <span className="gb-plan-badge" aria-hidden="true">
          <IconShieldCheck size={20} stroke={1.8} />
        </span>
        <div className="gb-plan-heading">
          <p className="gb-plan-title">{title}</p>
          {description ? <p className="gb-plan-desc">{description}</p> : null}
        </div>
      </div>

      {todos && todos.length > 0 ? (
        <ul className="gb-plan-todos">
          {todos.map((todo, i) => (
            <li key={i}>
              <IconCircleCheck size={16} stroke={1.8} aria-hidden="true" />
              <span>{todo}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="gb-plan-foot">
        <div className="gb-plan-actions">
          {onView ? (
            <Button type="button" className="gb-plan-btn" onClick={onView}>
              {t(locale, "chat.view")}
            </Button>
          ) : null}
          <Button
            type="button"
            className="gb-plan-btn gb-plan-btn--deny"
            onClick={onDeny}
            >
              {t(locale, "chat.deny")}
            </Button>
          {onApproveAll ? (
            <Button
              type="button"
              className="gb-plan-btn"
              onClick={onApproveAll}
              title={t(locale, "chat.approveAllTitle")}
            >
              {t(locale, "chat.approveAll")}
            </Button>
          ) : null}
        </div>
        <Button
          type="button"
          className="gb-plan-btn gb-plan-btn--approve"
          onClick={onApprove}
          title={t(locale, "chat.approveTitle")}
        >
          {t(locale, "chat.approve")}
          <kbd>Ctrl+Enter</kbd>
        </Button>
      </div>
    </div>
  );
}
