"use client";

import { createContext, useContext, useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { t, useLocale } from "../../lib/locale";
import { Button } from "@/components/ui/button";

export interface UsageData {
  scope: "turn" | "session";
  usage: {
    input: number;
    output: number;
    reasoning: number;
    cacheRead: number;
    cacheWrite: number;
    cost: number;
    total: number;
  };
  context?: {
    used: number;
    limit: number | null;
    pct: number | null;
  };
  model?: string;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

function formatCost(n: number): string {
  if (n === 0) return "$0";
  if (n < 0.01) return "<$0.01";
  return `$${n.toFixed(2)}`;
}

interface ContextValue {
  usage: UsageData | null;
  sessionUsage: UsageData | null;
}

const ContextCtx = createContext<ContextValue>({ usage: null, sessionUsage: null });

export interface ContextRootProps {
  usage?: UsageData | null;
  sessionUsage?: UsageData | null;
  threadId?: string | null;
  sessionId?: string | null;
  agent?: string;
  streaming?: boolean;
  children?: ReactNode;
}

function Root({
  usage: usageProp,
  sessionUsage: sessionUsageProp,
  threadId,
  sessionId = null,
  agent = "opencode",
  streaming = false,
  children,
}: ContextRootProps) {
  const controlled = usageProp !== undefined || sessionUsageProp !== undefined;
  const [turnUsage, setTurnUsage] = useState<UsageData | null>(null);
  const [fetchedSessionUsage, setFetchedSessionUsage] = useState<UsageData | null>(null);

  // Fetch historical usage when the thread changes.
  useEffect(() => {
    if (controlled) return;
    setTurnUsage(null);
    setFetchedSessionUsage(null);
    if (!threadId || agent !== "opencode") return;
    fetch(`/threads/${threadId}/usage`)
      .then((res) => res.json())
      .then((data) => {
        if (data.usage) setFetchedSessionUsage(data.usage);
      })
      .catch(() => {});
  }, [controlled, threadId, agent]);

  // Live usage while a turn runs. The stream is bound to the gitbot session id
  // — which only answers while a session store exists — so the connection is
  // only opened while streaming, and closed on 404/error instead of retrying.
  useEffect(() => {
    if (controlled || !sessionId || !streaming || agent !== "opencode") return;
    const eventSource = new EventSource(`/events?sessionId=${encodeURIComponent(sessionId)}`);
    eventSource.addEventListener("usage", (e: MessageEvent) => {
      try {
        const event = JSON.parse(e.data) as UsageData;
        if (event.scope === "turn") {
          setTurnUsage(event);
          // Merge the turn into the running session total.
          setFetchedSessionUsage((prev) => {
            if (!prev) return prev;
            const u = prev.usage;
            const d = event.usage;
            // The turn's footprint is the newest window state: OpenCode's own
            // formula, including the message's output and reasoning.
            const windowUsed =
              d.input + d.output + d.reasoning + d.cacheRead + d.cacheWrite;
            return {
              ...prev,
              usage: {
                input: u.input + d.input,
                output: u.output + d.output,
                reasoning: u.reasoning + d.reasoning,
                cacheRead: u.cacheRead + d.cacheRead,
                cacheWrite: u.cacheWrite + d.cacheWrite,
                cost: u.cost + d.cost,
                total: u.total + d.total,
              },
              ...(prev.context && prev.context.limit != null
                ? {
                    context: {
                      ...prev.context,
                      used: windowUsed,
                      pct: Math.min(999, Math.round((windowUsed / prev.context.limit) * 100)),
                    },
                  }
                : {}),
            };
          });
        } else if (event.scope === "session") {
          setFetchedSessionUsage(event);
          setTurnUsage(null);
        }
      } catch {}
    });
    // The store may already be gone (404) or the stream closed on "done" —
    // either way, stop EventSource's automatic reconnect loop.
    eventSource.onerror = () => eventSource.close();
    return () => eventSource.close();
  }, [controlled, sessionId, streaming, agent]);

  const usage = controlled ? (usageProp ?? null) : turnUsage;
  const sessionUsage = controlled ? (sessionUsageProp ?? null) : fetchedSessionUsage;

  if (!controlled && !sessionUsage) return null;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape" && document.activeElement instanceof HTMLElement && e.currentTarget.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }

  return (
    <ContextCtx.Provider value={{ usage, sessionUsage }}>
      <div data-slot="context-root" onKeyDown={onKeyDown}>
        {children ?? (
          <>
            <Trigger />
            <Content />
          </>
        )}
      </div>
    </ContextCtx.Provider>
  );
}

function Trigger({ children }: { children?: ReactNode }) {
  const locale = useLocale();
  const { usage, sessionUsage } = useContext(ContextCtx);
  const ctxSource = sessionUsage?.context ? sessionUsage : usage;
  const pct = ctxSource?.context?.pct ?? null;
  const used = ctxSource?.context?.used ?? 0;
  const cost = (sessionUsage ?? usage)?.usage.cost ?? 0;
  let contextColor = "var(--ok)";
  if (pct != null) {
    if (pct >= 85) contextColor = "var(--danger)";
    else if (pct >= 60) contextColor = "var(--amber)";
  }
  return (
    <Button type="button" data-slot="context-trigger" aria-label={t(locale, "chat.contextDetails")}>
      {children ?? (
        <>
          <span style={{ color: pct !== null || used > 0 ? contextColor : undefined }}>
            {pct !== null ? `${Math.round(pct)}%` : used > 0 ? formatTokens(used) : "—"}
          </span>
          <span>{formatCost(cost)}</span>
        </>
      )}
    </Button>
  );
}

function Item({ kind, label, value }: { kind: string; label: string; value: string }) {
  return (
    <div data-slot="context-item" data-kind={kind}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function Header({ children }: { children?: ReactNode }) {
  const locale = useLocale();
  const { usage, sessionUsage } = useContext(ContextCtx);
  const ctxSource = sessionUsage?.context ? sessionUsage : usage;
  const pct = ctxSource?.context?.pct ?? null;
  const used = ctxSource?.context?.used ?? 0;
  const limit = ctxSource?.context?.limit ?? null;
  return (
    <div data-slot="context-header">
      {children ?? (
        <>
          <span>{pct !== null ? `${Math.round(pct)}% ${t(locale, "chat.contextUsed").toLowerCase()}` : t(locale, "chat.context")}</span>
          <span>{formatTokens(used)}{limit !== null ? ` / ${formatTokens(limit)}` : ""}</span>
        </>
      )}
    </div>
  );
}

function Footer({ children }: { children?: ReactNode }) {
  const locale = useLocale();
  const { usage, sessionUsage } = useContext(ContextCtx);
  const total = (sessionUsage ?? usage)?.usage.cost ?? 0;
  return (
    <div data-slot="context-footer">
      {children ?? <span>{t(locale, "chat.sessionTotal")}: {formatCost(total)}</span>}
    </div>
  );
}

function Content({ children }: { children?: ReactNode }) {
  const locale = useLocale();
  const { usage, sessionUsage } = useContext(ContextCtx);
  const u = (sessionUsage ?? usage)?.usage;
  const ctx = sessionUsage?.context ?? usage?.context;
  const turnCost = usage?.usage.cost ?? 0;
  const sessionCost = (sessionUsage ?? usage)?.usage.cost ?? 0;
  return (
    <div data-slot="context-hover" data-open="false">
      <Header />
      <div data-slot="context-body">
        {children ?? (
          <>
            {u && (
              <>
                <Item kind="input" label={t(locale, "chat.tokenInput")} value={formatTokens(u.input)} />
                <Item kind="output" label={t(locale, "chat.tokenOutput")} value={formatTokens(u.output)} />
                {u.reasoning > 0 && <Item kind="reasoning" label={t(locale, "chat.tokenReasoning")} value={formatTokens(u.reasoning)} />}
                {u.cacheRead > 0 && <Item kind="cacheRead" label={t(locale, "chat.cacheRead")} value={formatTokens(u.cacheRead)} />}
                {u.cacheWrite > 0 && <Item kind="cacheWrite" label={t(locale, "chat.cacheWrite")} value={formatTokens(u.cacheWrite)} />}
                <Item kind="costTurn" label={t(locale, "chat.costTurn")} value={formatCost(turnCost)} />
                <Item kind="costSession" label={t(locale, "chat.costSession")} value={formatCost(sessionCost)} />
              </>
            )}
            {ctx && (
              <Item kind="contextUsed" label={t(locale, "chat.contextUsed")} value={`${formatTokens(ctx.used)}${ctx.limit ? ` / ${formatTokens(ctx.limit)}` : ""}`} />
            )}
          </>
        )}
      </div>
      <Footer />
    </div>
  );
}

const Context = { Root, Trigger, Content, Item, Header, Footer };
export default Context;