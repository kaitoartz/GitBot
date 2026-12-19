"use client";

import AnimatedActionIcon from "./animated-action-icon";
import BotFace from "./bot-face";
import BotName from "./bot-name";
import { botTile } from "./bot-avatar";
import { defaultMascotFor, getAvatarPref, resolveAvatar } from "../lib/avatar-prefs";
import { ArrowRightIcon } from "@animateicons/react/lucide/arrow-right-icon";
import { CheckIcon } from "@animateicons/react/lucide/check-icon";
import { CopyIcon } from "@animateicons/react/lucide/copy-icon";
import { CodeIcon } from "@animateicons/react/lucide/code-icon";
import { StoreIcon } from "@animateicons/react/lucide/store-icon";
import { ShieldCheckIcon } from "@animateicons/react/lucide/shield-check-icon";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { BackButton, CloseButton } from "./panel-controls";
import { parseShare, shareCode, sharePrefix } from "../lib/share";
import { MARKETPLACE_PUBLISH_GUIDE_URL, MARKETPLACE_PUBLISH_PROMPT } from "../lib/marketplace-publish";
import botAuthorPromptLines from "../lib/bot-author-prompt.json";
import { useScrollEdge } from "../lib/use-scroll-edge";
import { t, useLocale, type MessageKey } from "../lib/locale";
import type { Bot } from "../lib/gitbot";

function Shell({
  title,
  onClose,
  onBack,
  inactive = false,
  headerContent,
  children,
}: {
  title: string;
  onClose: () => void;
  onBack?: () => void;
  inactive?: boolean;
  headerContent?: React.ReactNode;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const shellLocale = useLocale();
  const shellTr = (key: MessageKey) => t(shellLocale, key);
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    (dialog?.querySelector<HTMLElement>("[data-initial-focus]") ?? dialog?.querySelector<HTMLElement>("button"))?.focus();
  }, [title]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), a[href], textarea:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])',
    ) ?? []);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  return (
    <div className="backdrop" inert={inactive} aria-hidden={inactive} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} className="modal" role="dialog" aria-modal={!inactive} aria-label={title} onKeyDown={handleKeyDown}>
        <div className="modal-head">
          {onBack && <BackButton onClick={onBack} aria-label={shellTr("share.backOptions")}>{null}</BackButton>}
          <h2>{title}</h2>
          <CloseButton onClick={onClose} />
          {headerContent}
        </div>
        {children}
      </div>
    </div>
  );
}

export function CreateBotWithAgentModal({ onClose }: { onClose: () => void }) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const [copied, setCopied] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const prompt = botAuthorPromptLines.join("\n");
  const scrollEdge = useScrollEdge(promptRef, prompt);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      promptRef.current?.focus();
      promptRef.current?.select();
    }
  }

  return (
    <Shell title={tr("share.createAgent")} onClose={onClose}>
      <div className="agent-create-content">
        <p className="agent-create-intro">{tr("share.createAgentIntro")}</p>
        <div className="field share-code-field agent-create-prompt">
          <label htmlFor="bot-author-prompt">{tr("share.agentPrompt")}<span className="share-code-format">Markdown</span></label>
          <div className="share-code-viewport">
            <div className={`chat-scroll-edge chat-scroll-edge-top${scrollEdge === "top" ? " is-visible" : ""}`} aria-hidden="true" />
            <textarea
              ref={promptRef}
              id="bot-author-prompt"
              className="code"
              readOnly
              spellCheck={false}
              value={prompt}
              onFocus={(event) => event.target.select()}
            />
            <div className={`chat-scroll-edge chat-scroll-edge-bottom${scrollEdge === "bottom" ? " is-visible" : ""}`} aria-hidden="true" />
          </div>
        </div>
        <div className="share-copy-actions">
          <div className="share-copy-privacy">
            <span className="share-privacy-icon" style={{ color: "var(--brand-sun)" }} aria-hidden="true">
              <AnimatedActionIcon icon={ShieldCheckIcon} size={22} />
            </span>
            <p>{tr("share.agentPrivacy")}</p>
          </div>
          <button type="button" className="btn-primary share-copy-button" data-initial-focus data-copied={copied} onClick={copyPrompt} aria-label={copied ? tr("share.promptCopied") : tr("share.copyPrompt")}>
            <span aria-hidden="true"><AnimatedActionIcon icon={CopyIcon} size={16} />{tr("share.copyPrompt")}</span>
            <span aria-hidden="true"><AnimatedActionIcon icon={CheckIcon} size={16} />{tr("share.promptCopied")}</span>
          </button>
        </div>
      </div>
    </Shell>
  );
}

// The publishing prompt is the Library guide verbatim, so it is the same for
// everyone: no bot to choose, nothing to customise before copying.
function PublishPrompt() {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const scrollEdge = useScrollEdge(promptRef, MARKETPLACE_PUBLISH_PROMPT);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(MARKETPLACE_PUBLISH_PROMPT);
      setCopyError(false);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
      setCopyError(true);
      promptRef.current?.focus();
      promptRef.current?.select();
    }
  }

  return (
    <div className="publish-content">
      <p className="publish-intro">{tr("share.publishIntro")}</p>
      <div className="field share-code-field publish-prompt">
        <label htmlFor="marketplace-publish-prompt">{tr("share.publishingPrompt")}<span className="share-code-format">Markdown</span></label>
        <div className="share-code-viewport">
          <div className={`chat-scroll-edge chat-scroll-edge-top${scrollEdge === "top" ? " is-visible" : ""}`} aria-hidden="true" />
          <textarea ref={promptRef} id="marketplace-publish-prompt" className="code" readOnly spellCheck={false} value={MARKETPLACE_PUBLISH_PROMPT} aria-describedby="publish-review-note" />
          <div className={`chat-scroll-edge chat-scroll-edge-bottom${scrollEdge === "bottom" ? " is-visible" : ""}`} aria-hidden="true" />
        </div>
      </div>
      <div className="share-copy-actions">
        <div className="share-copy-privacy">
          <span className="share-privacy-icon" style={{ color: "var(--brand-sun)" }} aria-hidden="true"><AnimatedActionIcon icon={ShieldCheckIcon} size={22} /></span>
          <div>
            <p id="publish-review-note">{tr("share.publishReview")}</p>
            <span className="share-copy-status" role="status" aria-live="polite">{copyError ? tr("share.selectCopyManually") : ""}</span>
          </div>
        </div>
        <button type="button" className="btn-primary share-copy-button" data-initial-focus data-copied={copied} onClick={copyPrompt} aria-label={copied ? tr("share.publishCopied") : tr("share.copyPublishing")}>
          <span aria-hidden="true"><AnimatedActionIcon icon={CopyIcon} size={16} />{tr("share.copyPrompt")}</span>
          <span aria-hidden="true"><AnimatedActionIcon icon={CheckIcon} size={16} />{tr("share.promptCopied")}</span>
        </button>
      </div>
      <div className="publish-manual">
        <div><strong>{tr("share.publishManually")}</strong><p>{tr("share.publishManuallyDesc")}</p></div>
        <a className="btn-secondary" href={MARKETPLACE_PUBLISH_GUIDE_URL} target="_blank" rel="noreferrer">{tr("share.openGuide")}<AnimatedActionIcon icon={ArrowRightIcon} size={16} aria-hidden="true" /></a>
      </div>
    </div>
  );
}

export function PublishToMarketplaceModal({ onClose, inactive = false }: { onClose: () => void; inactive?: boolean }) {
  const locale = useLocale();
  return (
    <Shell title={t(locale, "share.publish")} onClose={onClose} inactive={inactive}>
      <PublishPrompt />
    </Shell>
  );
}

// Sharing is explicit: opening the dialog never changes the clipboard.
export function ShareModal({
  bot,
  onClose,
  onLearnMore,
  inactive = false,
  initialView = "options",
}: {
  bot: Bot;
  onClose: () => void;
  onLearnMore?: () => void;
  inactive?: boolean;
  initialView?: "options" | "code" | "publish";
}) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const [view, setView] = useState<"options" | "code" | "publish">(initialView);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  const codeRef = useRef<HTMLTextAreaElement>(null);
  const scrollEdge = useScrollEdge(codeRef, view);
  const code = shareCode(bot as unknown as Record<string, unknown>);
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopyError(false);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
      setCopyError(true);
      codeRef.current?.focus();
      codeRef.current?.select();
    }
  }
  const avatar = resolveAvatar(getAvatarPref(bot.id), { mascot: defaultMascotFor(bot.id), color: botTile(bot.id) });
  return (
    <Shell
      title={view === "code" ? tr("share.withCode") : view === "publish" ? tr("share.publish") : `${tr("share.shareBotName")} ${bot.name}`}
      headerContent={view === "code" ? (
          <div className="share-code-intro">
            <p>{tr("share.codeIntro")} <BotName color={avatar.color}>{bot.name}</BotName> {onLearnMore && <button type="button" className="text-action share-learn-more" onClick={onLearnMore}>{t(locale, "chat.learnMore")}</button>}</p>
          </div>
      ) : undefined}
      onClose={onClose}
      inactive={inactive}
      onBack={view !== "options" && initialView === "options" ? () => setView("options") : undefined}
    >
      {view === "options" ? (
        <>
          <p className="share-intro">{tr("share.chooseHow")}</p>
          <div className="share-methods">
            <button type="button" className="share-method" onClick={() => setView("code")} data-initial-focus>
              <span className="share-method-icon" aria-hidden="true">
                <AnimatedActionIcon icon={CodeIcon} size={19} />
              </span>
              <span className="share-method-copy">
                <strong>{tr("share.withCode")}</strong>
                <span>{tr("share.codeDesc")}</span>
              </span>
              <AnimatedActionIcon icon={ArrowRightIcon} className="share-method-arrow" size={17} aria-hidden="true" />
            </button>
            <button type="button" className="share-method" onClick={() => setView("publish")}>
              <span className="share-method-icon" aria-hidden="true">
                <AnimatedActionIcon icon={StoreIcon} size={19} />
              </span>
              <span className="share-method-copy">
                <strong>{tr("share.publish")}</strong>
                <span>{tr("share.publishDesc")}</span>
              </span>
              <AnimatedActionIcon icon={ArrowRightIcon} className="share-method-arrow" size={17} aria-hidden="true" />
            </button>
          </div>
        </>
      ) : view === "code" ? (
        <>
          <div className="share-bot-summary">
            <BotFace mascot={avatar.mascot} color={avatar.color} size={72} />
            <div>
              <h3>{bot.name}</h3>
              {bot.description?.trim() && <p>{bot.description}</p>}
            </div>
          </div>
          <div className="share-code-content">
            <div className="field share-code-field">
              <label htmlFor="bot-share-code">{tr("share.botCode")}<span className="share-code-format">Base64URL</span></label>
              <div className="share-code-viewport">
              <div className={`chat-scroll-edge chat-scroll-edge-top${scrollEdge === "top" ? " is-visible" : ""}`} aria-hidden="true" />
              <textarea
                ref={codeRef}
                id="bot-share-code"
                className="code"
                readOnly
                rows={3}
                spellCheck={false}
                value={code}
                onFocus={(e) => e.target.select()}
                aria-describedby="share-code-privacy"
              />
              <div className={`chat-scroll-edge chat-scroll-edge-bottom${scrollEdge === "bottom" ? " is-visible" : ""}`} aria-hidden="true" />
              </div>
            </div>
          </div>
          <div className="share-copy-actions">
            <div className="share-copy-privacy">
              <span className="share-privacy-icon" style={{ color: avatar.color }} aria-hidden="true">
                <AnimatedActionIcon icon={ShieldCheckIcon} size={22} />
              </span>
              <div>
                <p id="share-code-privacy">{tr("share.codePrivacy")}<br />{tr("share.codePrivacy2")}</p>
                <span className="share-copy-status" role="status" aria-live="polite">{copyError ? tr("share.selectCodeManually") : ""}</span>
              </div>
            </div>
            <button type="button" className="btn-primary share-copy-button" data-initial-focus data-copied={copied} onClick={copyCode} aria-label={copied ? t(locale, "queue.copied") : tr("share.copyCode")}>
              <span aria-hidden="true"><AnimatedActionIcon icon={CopyIcon} size={16} />{tr("share.copyCode")}</span>
              <span aria-hidden="true"><AnimatedActionIcon icon={CheckIcon} size={16} />{t(locale, "queue.copied")}</span>
            </button>
          </div>
        </>
      ) : (
        <PublishPrompt />
      )}
    </Shell>
  );
}

// Import bot. Copy verbatim from the original.
export function ImportModal({
  onClose,
  onAdd,
  onLearnMore,
  inactive = false,
}: {
  onClose: () => void;
  onAdd: (bot: Record<string, unknown>) => void;
  onLearnMore?: () => void;
  inactive?: boolean;
}) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const [text, setText] = useState("");
  const codeRef = useRef<HTMLTextAreaElement>(null);
  const scrollEdge = useScrollEdge(codeRef);
  const parsed = text.trim() ? parseShare(text) : null;
  const bad = text.trim() !== "" && !parsed;
  return (
    <Shell title={tr("shell.importBot")} onClose={onClose} inactive={inactive} headerContent={
      <div className="share-code-intro">
        <p>{tr("share.importIntro")} {onLearnMore && <button type="button" className="text-action share-learn-more" onClick={onLearnMore}>{t(locale, "chat.learnMore")}</button>}</p>
      </div>
    }>
      <div className="import-content">
      <div className="share-code-content">
        <div className="field share-code-field">
          <label htmlFor="bot-import-code">{tr("share.botCode")}<span className="share-code-format">Base64URL / JSON</span></label>
          <div className="share-code-viewport">
            <div className={`chat-scroll-edge chat-scroll-edge-top${scrollEdge === "top" ? " is-visible" : ""}`} aria-hidden="true" />
            <textarea
              ref={codeRef}
              id="bot-import-code"
              className="code"
              data-initial-focus
              spellCheck={false}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={`${sharePrefix()}…`}
              aria-invalid={bad}
              aria-describedby={bad ? "bot-import-error" : undefined}
            />
            <div className={`chat-scroll-edge chat-scroll-edge-bottom${scrollEdge === "bottom" ? " is-visible" : ""}`} aria-hidden="true" />
          </div>
        </div>
      </div>
      {bad && <p className="chat-error" id="bot-import-error" role="alert">{tr("share.importCodeInvalid")}</p>}
      {parsed && (
        <div className="share-bot-summary" aria-live="polite">
          <span className="share-method-icon" aria-hidden="true"><AnimatedActionIcon icon={CodeIcon} size={24} /></span>
          <div>
            <h3>{String(parsed.name)}</h3>
            {typeof parsed.description === "string" && parsed.description.trim() && <p>{parsed.description}</p>}
            {typeof parsed.setupInstructions === "string" && parsed.setupInstructions.trim() !== "" && (
              <p>{tr("share.importNeedsSetup")}</p>
            )}
          </div>
        </div>
      )}
      <div className="share-copy-actions">
        <div className="share-copy-privacy">
          <span className="share-privacy-icon" style={{ color: "var(--brand-sun)" }} aria-hidden="true">
            <AnimatedActionIcon icon={ShieldCheckIcon} size={22} />
          </span>
          <p>{tr("share.importPrivacy")}<br />{tr("share.importPrivacy2")}</p>
        </div>
        <button type="button" className="btn-primary" disabled={!parsed} onClick={() => parsed && onAdd(parsed)}>
          {tr("shell.importBot")}
        </button>
      </div>
      </div>
    </Shell>
  );
}
