"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getModelCatalog, type CatalogModel } from "../lib/api";
import { t, useLocale } from "../lib/locale";

/**
 * Combobox for a single model reference. The provider's live catalog is the
 * primary path: type a name or a lane ("auto/", "qwen/") and pick from the
 * list. A raw typed reference stays valid, so models the catalog does not
 * index can still be entered by hand.
 */
export default function ModelCombobox({
  value,
  onChange,
  onPick,
  placeholder,
  ariaLabel,
  provider = "magpie",
}: {
  value: string;
  onChange: (ref: string) => void;
  /** Called on list pick / Enter, so hosts can act on the chosen ref. */
  onPick?: (ref: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  provider?: string;
}) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<CatalogModel[] | null>(null);
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const activeProvider = provider.trim() || "magpie";

  // Switching providers invalidates the loaded list: the next open must fetch
  // the new provider's catalog instead of showing the previous one.
  useEffect(() => {
    setCatalog(null);
  }, [activeProvider]);

  // Load the catalog once, on first open. An outage degrades to free-text
  // entry: the list is empty and what the user typed is kept as is.
  useEffect(() => {
    if (!open || catalog !== null) return;
    let alive = true;
    getModelCatalog(activeProvider).then(
      (res) => {
        if (alive) setCatalog(res.models);
      },
      () => {
        if (alive) setCatalog([]);
      },
    );
    return () => {
      alive = false;
    };
  }, [open, catalog, activeProvider]);

  // Close on outside mousedown, like any dropdown.
  useEffect(() => {
    if (!open) return;
    function onDown(ev: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const filtered = useMemo(() => {
    if (!catalog) return [];
    const q = value.trim().toLowerCase();
    if (!q) return catalog.slice(0, 40);
    return catalog
      .filter((m) => m.id.toLowerCase().includes(q) || m.ref.toLowerCase().includes(q))
      .slice(0, 40);
  }, [catalog, value]);

  useEffect(() => {
    setHighlight(0);
  }, [value]);

  function pick(ref: string) {
    onChange(ref);
    onPick?.(ref);
    setOpen(false);
  }

  function onKeyDown(ev: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || !filtered.length) {
      if (ev.key === "Escape") setOpen(false);
      return;
    }
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      setHighlight((h) => Math.min(h + 1, filtered.length - 1));
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (ev.key === "Enter") {
      // Pick the highlighted entry; a full match for what was typed is a no-op
      // close, so Enter on an already-typed reference does not rewrite it.
      const hit = filtered[highlight];
      if (hit && hit.ref.toLowerCase() !== value.trim().toLowerCase()) {
        ev.preventDefault();
        pick(hit.ref);
      } else {
        // Nothing to pick: leave the typed text with the host (free entry).
        setOpen(false);
        onPick?.(value.trim());
      }
    } else if (ev.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="model-combobox" ref={rootRef}>
      <input
        value={value}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls="model-combobox-list"
        aria-label={ariaLabel}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {open && (
        <div className="model-combobox-list" id={listId} role="listbox" aria-label={t(locale, "model.catalog")}>
          {catalog === null && (
            <div className="model-combobox-empty" role="status">{t(locale, "model.loadingCatalog")}</div>
          )}
          {catalog !== null && !filtered.length && (
            <div className="model-combobox-empty">
              {t(locale, "model.noCatalogMatch")}
            </div>
          )}
          {filtered.map((m, i) => (
            <button
              key={m.ref}
              type="button"
              role="option"
              aria-selected={i === highlight}
              className={[
                "model-combobox-option",
                i === highlight ? "selected" : "",
                m.known === false ? "unusable" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => pick(m.ref)}
              title={
                m.known === false
                  ? t(locale, "model.unknownExplanation")
                  : undefined
              }
            >
              <span className="model-combobox-id" title={m.id}>{m.id}</span>
              {m.known === false ? (
                <span className="model-combobox-unusable" title={t(locale, "model.notInRegistry")}>
                  {t(locale, "model.notInOpenCode")}
                </span>
              ) : null}
              {m.image ? (
                <span className="model-combobox-vision" title={t(locale, "model.acceptsImages")}>
                  {t(locale, "model.vision")}
                </span>
              ) : null}
              {isFreeRef(m.ref) ? <span className="model-combobox-tier">free</span> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Free tier marker, matching the catalog's own naming (`:free`, `-free`, `.../free`). */
function isFreeRef(ref: string): boolean {
  return /(^|\/)free|[:\-]free$|\/free\b/i.test(ref);
}
