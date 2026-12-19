"use client";

import AnimatedActionIcon from "./animated-action-icon";
import { MoonIcon } from "@animateicons/react/lucide/moon-icon";
import { SunIcon } from "@animateicons/react/lucide/sun-icon";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { t, useLocale } from "../lib/locale";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

type Theme = "light" | "dark";

// Top-bar theme switch. layout.tsx restores the saved theme before paint.
export default function ThemeButton() {
  const locale = useLocale();
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    setTheme(
      document.documentElement.dataset.theme === "light" ? "light" : "dark",
    );
  }, []);

  function toggle() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("gitbot-theme", next);
    } catch {
      // private mode — theme just won't persist
    }
    setTheme(next);
  }

  const label = t(locale, theme === "dark" ? "theme.switchToLight" : "theme.switchToDark");

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              className="theme-btn"
              onClick={toggle}
              aria-label={label}
            />
          }
        >
          {theme === "dark" ? (
            <AnimatedActionIcon icon={SunIcon} size={18} aria-hidden="true" />
          ) : (
            <AnimatedActionIcon icon={MoonIcon} size={18} aria-hidden="true" />
          )}
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
