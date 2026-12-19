"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { ArrowRightIcon } from "@animateicons/react/lucide/arrow-right-icon";
import AnimatedActionIcon from "./animated-action-icon";
import { PanelBack } from "./panel-controls";
import { t, useLocale, type MessageKey } from "../lib/locale";

export type LearnMoreKind = "marketplace" | "share" | "import" | "permissions";

type Section = { title: MessageKey; text: MessageKey };
const sharingSections: Section[] = [
  { title: "learn.shareIncludesTitle", text: "learn.shareIncludesText" },
  { title: "learn.staysTitle", text: "learn.staysText" },
  { title: "learn.checkTitle", text: "learn.checkText" },
];

const content = {
  marketplace: {
    title: "learn.marketplaceTitle",
    lead: "learn.marketplaceLead",
    light: "/marketplace/learn-more-marketplace-light.webp",
    dark: "/marketplace/learn-more-marketplace-dark.webp",
    sections: sharingSections,
    note: "learn.marketplaceNote",
    back: "learn.backMarketplace",
  },
  share: {
    title: "learn.shareTitle",
    lead: "learn.shareLead",
    light: "/marketplace/learn-more-share-light.webp",
    dark: "/marketplace/learn-more-share-dark.webp",
    sections: sharingSections,
    back: "learn.backShare",
  },
  import: {
    title: "learn.importTitle",
    lead: "learn.importLead",
    light: "/marketplace/learn-more-import-light.webp",
    dark: "/marketplace/learn-more-import-dark.webp",
    sections: [
      { title: "learn.importCanSetTitle", text: "learn.importCanSetText" },
      { title: "learn.importNotComesTitle", text: "learn.importNotComesText" },
      { title: "learn.importReviewTitle", text: "learn.importReviewText" },
    ],
    back: "learn.backImport",
  },
  permissions: {
    title: "learn.permissionsTitle",
    lead: "learn.permissionsLead",
    light: "/marketplace/learn-more-permissions-light.webp",
    dark: "/marketplace/learn-more-permissions-dark.webp",
    sections: [
      { title: "learn.permissionsAskTitle", text: "learn.permissionsAskText" },
      { title: "learn.permissionsAutoTitle", text: "learn.permissionsAutoText" },
      { title: "learn.permissionsPlanTitle", text: "learn.permissionsPlanText" },
    ],
    note: "learn.permissionsNote",
    back: "learn.backConversation",
  },
} as const;

export default function LearnMorePanel({ kind, onBack }: { kind: LearnMoreKind; onBack: () => void }) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const panelRef = useRef<HTMLDivElement>(null);
  const backRef = useRef(onBack);
  backRef.current = onBack;
  const item = content[kind];

  useEffect(() => {
    panelRef.current?.querySelector<HTMLButtonElement>(".back-btn")?.focus({ preventScroll: true });
    function handleOutsideClick(event: PointerEvent) {
      if (event.target instanceof Node && !panelRef.current?.parentElement?.contains(event.target)) {
        backRef.current();
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      backRef.current();
    }
    document.addEventListener("pointerdown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, []);

  function keepFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const buttons = Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  return (
    <div ref={panelRef} className="profile-pane learn-more-pane" role="dialog" aria-modal="true" aria-labelledby="learn-more-title" onKeyDown={keepFocus}>
      <PanelBack onClick={onBack} aria-label={tr(item.back)} />
      <div className="profile-pane-inner">
        {"light" in item && <>
          <Image className="learn-more-cover-image light" src={item.light} alt="" width={1360} height={433} sizes="(max-width: 728px) calc(100vw - 48px), 680px" />
          <Image className="learn-more-cover-image dark" src={item.dark} alt="" width={1360} height={433} sizes="(max-width: 728px) calc(100vw - 48px), 680px" />
        </>}
        <article className="learn-more-article">
          <header className="learn-more-head">
            <h2 id="learn-more-title">{tr(item.title)}</h2>
            <p>{tr(item.lead)}</p>
          </header>
          {item.sections.map(({ title, text }) => (
            <section className="learn-more-section" key={title}>
              <AnimatedActionIcon icon={ArrowRightIcon} className="learn-more-section-arrow" size={16} />
              <div><h3>{tr(title)}</h3><p>{tr(text)}</p></div>
            </section>
          ))}
          {"note" in item && <p className="learn-more-note">{tr((item as { note: MessageKey }).note)}</p>}
        </article>
      </div>
    </div>
  );
}
