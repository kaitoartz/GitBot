"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";
import {
  IconBrandAzure,
  IconBrandGithub,
  IconBrandGoogle,
  IconBrandMeta,
  IconBrandOpenai,
  IconCheck,
  IconCpu,
  IconSearch,
  IconSparkles,
  IconX,
} from "@tabler/icons-react";
import { t, useLocale } from "../../lib/locale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type ModelOption = {
  id: string;
  label: string;
  provider?: string;
};

export default function ModelPickerPopover({
  models,
  value,
  onSelect,
  open,
  onClose,
}: {
  models: ModelOption[];
  value: string;
  onSelect: (id: string) => void;
  open: boolean;
  onClose: () => void;
}) {
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models;
    return models.filter((model) => {
      const provider = providerOf(model);
      return [model.label, model.id, provider].some((field) =>
        field.toLowerCase().includes(q),
      );
    });
  }, [models, query]);

  const activeIndex = Math.min(highlight, Math.max(filtered.length - 1, 0));

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setHighlight(0);
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    setHighlight(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function pick(id: string) {
    onSelect(id);
    onClose();
  }

  function onInputKeyDown(ev: React.KeyboardEvent<HTMLInputElement>) {
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      setHighlight((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (ev.key === "Enter") {
      const hit = filtered[activeIndex];
      if (hit) {
        ev.preventDefault();
        pick(hit.id);
      }
    }
  }

  return (
    <>
      <Button
        type="button"
        className="gb-popover-scrim"
        aria-label={t(locale, "chat.closeModelPicker")}
        tabIndex={-1}
        onClick={onClose}
      />
      <div className="gb-model-popover" role="dialog" aria-label={t(locale, "chat.chooseModel")}>
        <div className="gb-model-search">
          <IconSearch size={15} stroke={1.8} aria-hidden="true" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder={t(locale, "chat.searchModels")}
            aria-label={t(locale, "chat.searchModels")}
            role="combobox"
            aria-expanded
            aria-controls={listId}
            aria-autocomplete="list"
          />
          {query ? (
            <Button
              type="button"
              className="gb-model-clear"
              onClick={() => setQuery("")}
              aria-label={t(locale, "chat.clearSearch")}
            >
              <IconX size={13} stroke={2} aria-hidden="true" />
            </Button>
          ) : null}
        </div>
        <div className="gb-model-list" id={listId} role="listbox" aria-label={t(locale, "chat.models")}>
          {filtered.length === 0 ? (
            <p className="gb-model-empty">{t(locale, "chat.noModelsMatch")} &ldquo;{query}&rdquo;.</p>
          ) : (
            filtered.map((model, i) => {
              const active = model.id === value;
              const provider = providerOf(model);
              return (
                <Button
                  key={model.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={[
                    "gb-model-option",
                    active ? "is-active" : "",
                    i === activeIndex ? "is-highlight" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => pick(model.id)}
                >
                  <span className="gb-model-icon" aria-hidden="true">
                    {providerIcon(model.id || provider)}
                  </span>
                  <span className="gb-model-copy">
                    <span className="gb-model-name">{model.label}</span>
                    <span className="gb-model-meta">
                      {provider ? `${provider} · ${model.id}` : model.id}
                    </span>
                  </span>
                  {active ? (
                    <IconCheck
                      size={16}
                      stroke={2.2}
                      className="gb-model-check"
                      aria-hidden="true"
                    />
                  ) : null}
                </Button>
              );
            })
          )}
        </div>
      </div>
    </>
  );
}

function providerOf(model: ModelOption): string {
  if (model.provider) return model.provider;
  const slash = model.id.indexOf("/");
  return slash > 0 ? model.id.slice(0, slash) : "";
}

function providerLocalAsset(provider: string): { src: string; mono?: boolean } | null {
  const key = provider.toLowerCase();
  // Match routing / Magpie provider prefixes first
  if (key.includes("kiro")) return { src: "/providers/kiro.png" };
  if (key.includes("workbuddy")) return { src: "/providers/workbuddy.png" };
  if (key.includes("openrouter")) return { src: "/providers/openrouter.svg", mono: true };
  if (key.includes("nvidia")) return { src: "/providers/nvidia.svg" };
  if (key.includes("amd")) return { src: "/providers/amd.png" };
  if (key.includes("assembly")) return { src: "/providers/assemblyai.png" };
  if (key.includes("commandcode")) return { src: "/providers/commandcode.png" };
  if (key.includes("antseed")) return { src: "/providers/antseed.png" };
  if (key.includes("alibaba") || key.includes("dashscope")) return { src: "/providers/alibaba.svg" };
  if (key.includes("qwen")) return { src: "/providers/qwen.svg" };
  if (key.includes("google") || key.includes("antigravity") || key.includes("gemini")) return { src: "/providers/google.svg" };
  if (key.includes("anthropic") || key.includes("claude")) return { src: "/providers/anthropic.svg", mono: true };
  if (key.includes("openai") || key.includes("gpt")) return { src: "/providers/openai.svg", mono: true };
  if (key.includes("deepseek")) return { src: "/providers/deepseek.svg" };
  if (key.includes("azure")) return { src: "/providers/azure.svg" };
  if (key.includes("github")) return { src: "/providers/github.svg", mono: true };
  return null;
}

function FallbackProviderIcon({ provider, size }: { provider: string; size: number }): ReactElement {
  const key = provider.toLowerCase();
  if (key.includes("openai") || key.includes("gpt")) return <IconBrandOpenai size={size} stroke={1.7} />;
  if (key.includes("google") || key.includes("gemini")) return <IconBrandGoogle size={size} stroke={1.7} />;
  if (key.includes("meta") || key.includes("llama")) return <IconBrandMeta size={size} stroke={1.7} />;
  if (key.includes("azure")) return <IconBrandAzure size={size} stroke={1.7} />;
  if (key.includes("github")) return <IconBrandGithub size={size} stroke={1.7} />;
  if (key.includes("auto")) return <IconSparkles size={size} stroke={1.7} />;
  return <IconCpu size={size} stroke={1.7} />;
}

function ProviderLogo({ provider, size = 16 }: { provider: string; size?: number }): ReactElement {
  const [failed, setFailed] = useState(false);
  const match = providerLocalAsset(provider);
  if (!match || failed) {
    return <FallbackProviderIcon provider={provider} size={size} />;
  }
  return (
    <img
      src={match.src}
      alt=""
      width={size}
      height={size}
      decoding="async"
      onError={() => setFailed(true)}
      style={{
        width: size,
        height: size,
        objectFit: "contain",
        borderRadius: 3,
        display: "block",
        filter: match.mono ? "invert(1) brightness(1.1)" : undefined,
      }}
    />
  );
}

export function providerIcon(provider: string, size = 16): ReactElement {
  return <ProviderLogo key={provider} provider={provider} size={size} />;
}