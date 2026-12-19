"use client";

import AnimatedActionIcon from "./animated-action-icon";
import { ArrowLeftIcon } from "@animateicons/react/lucide/arrow-left-icon";
import { XIcon } from "@animateicons/react/lucide/x-icon";
import { useEffect, useRef, useState, type ButtonHTMLAttributes } from "react";
import { t, useLocale } from "../lib/locale";
import { Button } from "@/components/ui/button";

type ControlProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function CloseButton({ className = "", "aria-label": label, ...props }: ControlProps) {
  const locale = useLocale();
  const closeLabel = label ?? t(locale, "controls.close");
  return (
    <Button {...props} type="button" className={`close-btn ${className}`} aria-label={closeLabel} data-tip={closeLabel}>
      <AnimatedActionIcon icon={XIcon} size={18} aria-hidden="true" />
    </Button>
  );
}

export function BackButton({ children, ...props }: ControlProps) {
  const locale = useLocale();
  return (
    <Button {...props} type="button" className="back-btn">
      <AnimatedActionIcon icon={ArrowLeftIcon} size={16} aria-hidden="true" />
      {children ?? t(locale, "controls.back")}
    </Button>
  );
}

// Navigation belongs to the panel edge, outside its centered content column.
export function PanelBack(props: Omit<ControlProps, "children">) {
  const navRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let scroller = navRef.current?.parentElement ?? null;
    while (scroller) {
      const overflow = getComputedStyle(scroller).overflowY;
      if (overflow === "auto" || overflow === "scroll" || overflow === "overlay") break;
      scroller = scroller.parentElement;
    }
    if (!scroller) return;

    const update = () => setScrolled(scroller.scrollTop > 1);
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    return () => scroller.removeEventListener("scroll", update);
  }, []);

  return (
    <div ref={navRef} className={`panel-nav${scrolled ? " is-scrolled" : ""}`}>
      <BackButton {...props} />
    </div>
  );
}
