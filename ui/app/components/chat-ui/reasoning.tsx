"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { t, useLocale } from "../../lib/locale";
import ActivityShimmer from "./activity-shimmer";

export interface ReasoningProps {
  streaming?: boolean;
  variant?: string | null;
  turnStart?: number;
  activity?: string | null;
  /**
   * Optional reasoning text if exposed by a future backend protocol.
   * Currently GitBot's protocol (gitbot.ts) does not stream reasoning text; when omitted, only variant and duration render.
   */
  reasoningText?: string;
  children?: ReactNode;
}

interface ReasoningContextValue {
  streaming: boolean;
  variant: string | null;
  turnStart: number;
  activity: string | null;
  reasoningText?: string;
  elapsedSecs: number;
}

const ReasoningCtx = createContext<ReasoningContextValue>({
  streaming: false,
  variant: null,
  turnStart: 0,
  activity: null,
  elapsedSecs: 0,
});

function formatDuration(totalSecs: number): string {
  const s = Math.max(0, Math.floor(totalSecs));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

function Root({
  streaming = false,
  variant = null,
  turnStart = 0,
  activity = null,
  reasoningText,
  children,
}: ReasoningProps) {
  const [open, setOpen] = useState(streaming);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setOpen(streaming);
  }, [streaming]);

  useEffect(() => {
    if (!streaming || !turnStart) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [streaming, turnStart]);

  const elapsedSecs = turnStart > 0 ? Math.max(0, Math.floor((now - turnStart) / 1000)) : 0;

  return (
    <ReasoningCtx.Provider value={{ streaming, variant, turnStart, activity, reasoningText, elapsedSecs }}>
      <details
        data-slot="reasoning"
        data-streaming={streaming ? "true" : "false"}
        open={open}
        onToggle={(e) => setOpen(e.currentTarget.open)}
      >
        {children}
      </details>
    </ReasoningCtx.Provider>
  );
}

function Variant({
  variant: variantProp,
  className,
  title,
  children,
}: {
  variant?: string | null;
  className?: string;
  title?: string;
  children?: ReactNode;
}) {
  const locale = useLocale();
  const ctx = useContext(ReasoningCtx);
  const v = variantProp !== undefined ? variantProp : ctx.variant;
  return (
    <span data-slot="reasoning-variant" className={className} title={title}>
      {children ?? (v ? `${t(locale, "chat.thinking")} ${v}` : t(locale, "chat.thinkingAuto"))}
    </span>
  );
}

function Duration({ secs: secsProp }: { secs?: number }) {
  const ctx = useContext(ReasoningCtx);
  const secs = secsProp !== undefined ? secsProp : ctx.elapsedSecs;
  return <span data-slot="reasoning-duration">{formatDuration(secs)}</span>;
}

function Trigger({ children }: { children?: ReactNode }) {
  return (
    <summary data-slot="reasoning-trigger">
      {children ?? (
        <>
          <Variant />
          <Duration />
        </>
      )}
    </summary>
  );
}

function Content({
  reasoningText: textProp,
  children,
}: {
  /**
   * Optional reasoning text if exposed by a future backend protocol.
   * Currently GitBot's protocol (gitbot.ts) does not stream reasoning text; omitted unless supplied.
   */
  reasoningText?: string;
  children?: ReactNode;
}) {
  const locale = useLocale();
  const ctx = useContext(ReasoningCtx);
  const text = textProp !== undefined ? textProp : ctx.reasoningText;
  return (
    <div data-slot="reasoning-content">
      {children ?? (
        <>
          {ctx.streaming && <ActivityShimmer label={ctx.activity ?? `${t(locale, "chat.thinking")}.`} />}
          {text ? <div data-slot="reasoning-text">{text}</div> : null}
        </>
      )}
    </div>
  );
}

function ReasoningBase(props: ReasoningProps) {
  if (!props.streaming && !props.activity && !props.children) return null;
  return (
    <Root {...props}>
      {props.children ?? (
        <>
          <Trigger />
          <Content />
        </>
      )}
    </Root>
  );
}

const Reasoning = Object.assign(ReasoningBase, {
  Root,
  Trigger,
  Content,
  Variant,
  Duration,
});

export { Reasoning };
export default Reasoning;
