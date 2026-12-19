"use client";

import { useEffect } from "react";
import { t, useLocale } from "../lib/locale";

export default function LegacyV2() {
  const locale = useLocale();
  useEffect(() => {
    window.location.replace("/");
  }, []);

  return <a href="/">{t(locale, "legacy.openGamagitos")}</a>;
}
