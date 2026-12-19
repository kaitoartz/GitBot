"use client";

import { Children, isValidElement, memo, useEffect, useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import AnimatedActionIcon from "../animated-action-icon";
import { CheckIcon } from "@animateicons/react/lucide/check-icon";
import { ChatSource, ChatSources } from "./chat-source";
import { parseMarketplaceListing, type MarketplaceListing } from "../../lib/marketplace-publish";
import { getCodeLanguage, tokenizeJson, copyTextSafe } from "../../lib/markdown-plugins";
import React from "react";
import { t, useLocale } from "../../lib/locale";
import { Button } from "@/components/ui/button";

function MarketplaceListingCard({ listing, color }: { listing: MarketplaceListing; color?: string }) {
  const mascot = typeof listing.mascot === "string" ? listing.mascot : listing.mascot?.body;
  const listingColor = listing.color || (typeof listing.mascot === "object" ? `var(--${listing.mascot.color})` : color);
  const features = listing.features ?? listing.capabilities;
  const examplePrompt = listing.examplePrompt ?? listing.starterPrompt;
  const facts = [
    ["Agent", listing.agent],
    ["Model", listing.model],
    ["Permissions", listing.permissionMode],
    ["Mascot", mascot],
    ["Color", typeof listing.mascot === "object" ? listing.mascot.color : listing.color],
    ["Author", listing.author ? `${listing.author.name} (@${listing.author.github})` : undefined],
  ].filter((fact): fact is [string, string] => !!fact[1]);
  return (
    <section className="marketplace-listing-card" style={{ "--listing-color": listingColor } as React.CSSProperties} aria-label={`${listing.name} marketplace listing`}>
      <header className="marketplace-listing-head">
        <span className="marketplace-listing-emoji" aria-hidden="true">{listing.emoji || "🤖"}</span>
        <div>
          {listing.category && <span className="marketplace-listing-category">{listing.category}</span>}
          <h3>{listing.name}</h3>
          <p>{listing.description}</p>
        </div>
        <span className="marketplace-listing-state">Draft</span>
      </header>
      {facts.length > 0 && (
        <dl className="marketplace-listing-facts">
          {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
      {!!listing.tags?.length && <p className="marketplace-listing-tags"><b>Tags</b>{listing.tags.join(", ")}</p>}
      {!!listing.allowedTools?.length && <p className="marketplace-listing-tags"><b>Allowed tools</b>{listing.allowedTools.join(", ")}</p>}
      {!!listing.disallowedTools?.length && <p className="marketplace-listing-tags"><b>Blocked tools</b>{listing.disallowedTools.join(", ")}</p>}
      {listing.about && <section className="marketplace-listing-section"><h4>About</h4><p>{listing.about}</p></section>}
      {!!features?.length && (
        <section className="marketplace-listing-section">
          <h4>Features</h4>
          <ul>{features.map((item) => <li key={item}><AnimatedActionIcon icon={CheckIcon} size={15} aria-hidden="true" /><span>{item}</span></li>)}</ul>
        </section>
      )}
      {examplePrompt && <section className="marketplace-listing-section"><h4>Example prompt</h4><blockquote>{examplePrompt}</blockquote></section>}
      {listing.instructions && <section className="marketplace-listing-section"><h4>Instructions</h4><pre>{listing.instructions}</pre></section>}
      {listing.setupInstructions && <section className="marketplace-listing-section"><h4>Setup instructions</h4><pre>{listing.setupInstructions}</pre></section>}
    </section>
  );
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const [showLines, setShowLines] = useState(() => {
    try { return localStorage.getItem("gitbot:code-line-numbers") !== "false"; } catch { return true; }
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const lines = code.replace(/\n$/, "").split("\n");
  return (
    <pre data-slot="code-block" data-lines={showLines ? "true" : "false"}>
      <div data-slot="code-header">
        <span data-slot="code-lang">{language}</span>
        <Button type="button" data-slot="code-copy" data-copied={copied ? "true" : "false"} onClick={() => { void copyTextSafe(code).then((ok) => { if (!ok) return; setCopied(true); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setCopied(false), 1500); }); }}>{copied ? t(locale, "chat.copied") : t(locale, "chat.copy")}</Button>
        <Button type="button" data-slot="code-lines" aria-pressed={showLines} onClick={() => setShowLines((v) => { const next = !v; try { localStorage.setItem("gitbot:code-line-numbers", String(next)); } catch { void 0; } return next; })}>{t(locale, "chat.lines")}</Button>
      </div>
      <code>
        {lines.map((line, i) => (
          <span data-slot="code-line" key={i}>
            {showLines && <span data-slot="code-line-no">{i + 1}</span>}
            <span>{line}</span>
          </span>
        ))}
      </code>
    </pre>
  );
}

function JsonDetails({ code }: { code: string }) {
  let parsed: unknown;
  try { parsed = JSON.parse(code); } catch { parsed = null; }
  const pretty = parsed === null ? code : JSON.stringify(parsed, null, 2);
  return (
    <details data-slot="json-details">
      <summary data-slot="json-summary">JSON</summary>
      <pre data-slot="json-body">{tokenizeJson(pretty).map((t, i) => <span key={i} data-slot="json-token" data-kind={t.kind}>{t.value}</span>)}</pre>
    </details>
  );
}

// Markdown parsing is the expensive part of a long thread: every parent
// re-render (typewriter tick, scroll, composer keystroke) would otherwise parse
// every bubble again. Memoize by text so only the live bubble re-parses.
const RichText = memo(function RichText({ text, botColor }: { text: string; botColor?: string }) {
  const locale = useLocale();
  const urls: string[] = [];
  return (
    <div className="md">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => {
            const child = Children.toArray(children)[0];
            const lang = getCodeLanguage(child);
            if (lang === "marketplace-listing") {
              const listing = parseMarketplaceListing(String(isValidElement<{ children?: ReactNode }>(child) ? child.props.children : children).trim());
              if (listing) return <MarketplaceListingCard listing={listing} color={botColor} />;
            }
            const code = String(isValidElement<{ children?: ReactNode }>(child) ? child.props.children : children).replace(/\n$/, "");
            if (lang === "json") return <JsonDetails code={code} />;
            return <CodeBlock code={code} language={lang ?? "text"} />;
          },
          table: ({ children }) => <div data-slot="table-wrap"><table>{children}</table></div>,
          a: ({ node, href, children, ...props }) => {
            if (href && /^https?:\/\//i.test(href)) {
              if (!urls.includes(href)) urls.push(href);
              return (
                <ChatSource href={href} sourceType="url">
                  <ChatSource.Trigger href={href}>
                    <ChatSource.Icon href={href} title={String(children)} />
                    <ChatSource.Title>{children}</ChatSource.Title>
                  </ChatSource.Trigger>
                  <ChatSource.Preview>{href}</ChatSource.Preview>
                </ChatSource>
              );
            }
            return <span>{children}</span>;
          },
        }}
      >
      {text}
      </Markdown>
      {urls.length >= 2 && (
        <ChatSources>
          <ChatSources.Trigger>{t(locale, "chat.sources")}</ChatSources.Trigger>
          <ChatSources.Content>
            <ChatSources.List>
              {urls.slice(0, 5).map((url) => (
                <li key={url}>
                  <ChatSource href={url} sourceType="url">
                    <ChatSource.Trigger href={url}>
                      <ChatSource.Icon href={url} />
                      <ChatSource.Title>{url}</ChatSource.Title>
                    </ChatSource.Trigger>
                    <ChatSource.Preview>{url}</ChatSource.Preview>
                  </ChatSource>
                </li>
              ))}
            </ChatSources.List>
          </ChatSources.Content>
        </ChatSources>
      )}
    </div>
  );
});

export default RichText;