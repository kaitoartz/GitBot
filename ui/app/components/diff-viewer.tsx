"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { XIcon } from "@animateicons/react/lucide/x-icon";
import { getDiffs } from "../lib/api";
import { parseUnifiedDiff, filterFiles, type FileDiff } from "../lib/diff";
import LoadingState from "./loading-state";
import { t, useLocale, type MessageKey } from "../lib/locale";
import { Button } from "@/components/ui/button";

/**
 * Full-diff viewer for the files a turn touched: click a file chip in the
 * run summary and this overlay shows the unified diff with line numbers,
 * add/delete coloring, and per-file counters. The diff is the repo's
 * working tree (HEAD → now), so it reflects what the bot actually left on
 * disk — the file list is scoped to the turn's tool calls.
 *
 * ponytail: a turn-scoped diff (snapshot before/after the turn) would need
 * server-side snapshots; add when "diff of THIS turn, not the tree" matters.
 */
export default function DiffViewer({
  files,
  repoPath,
  onClose,
}: {
  /** Paths the turn's tool calls touched (from the run summary). */
  files: string[];
  repoPath?: string;
  onClose: () => void;
}) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const [diffs, setDiffs] = useState<FileDiff[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(files[0] ?? "");

  useEffect(() => {
    let alive = true;
    getDiffs(repoPath)
      .then(({ diff }) => {
        if (!alive) return;
        // Scope to the turn's files; files the diff no longer mentions (reverted
        // or committed mid-session) simply drop out.
        const all = parseUnifiedDiff(diff);
        const scoped = filterFiles(all, files);
        setDiffs(scoped);
        setSelected((cur) =>
          scoped.some((f) => f.file === cur) ? cur : scoped[0]?.file ?? "",
        );
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : tr("diff.couldNotRead"));
      });
    return () => {
      alive = false;
    };
  }, [repoPath, files]);

  const current = useMemo(
    () => diffs?.find((f) => f.file === selected) ?? null,
    [diffs, selected],
  );

  useEffect(() => {
    function esc(ev: KeyboardEvent) {
      if (ev.key === "Escape") onClose();
    }
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="diff-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={tr("diff.viewer")}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="diff-modal">
        <div className="diff-modal-head">
          <div className="diff-title-group">
            <span className="diff-eyebrow">{tr("diff.workingTree")}</span>
            <h2 className="diff-title">{tr("diff.title")}</h2>
          </div>
          <Button type="button" className="icon-btn diff-close" onClick={onClose} aria-label={tr("diff.close")}>
            <XIcon size={16} />
          </Button>
        </div>

        {error && <p className="chat-error">{error}</p>}
        {diffs === null && !error && (
          <div className="diff-loading">
            <LoadingState label={tr("diff.reading")} variant="Dots" />
          </div>
        )}
        {diffs !== null && diffs.length === 0 && (
          <p className="diff-empty">
            {tr("diff.empty")} {files.length} {tr(files.length === 1 ? "diff.fileSuffix" : "diff.emptySuffix")}
          </p>
        )}

        {diffs !== null && diffs.length > 0 && (
          <div className="diff-layout">
            <nav className="diff-file-list" role="listbox" aria-label={tr("diff.changedFiles")}>
              {diffs.map((f, i) => (
                <Button
                  key={f.file}
                  type="button"
                  role="option"
                  aria-selected={f.file === selected}
                  className={f.file === selected ? "diff-file-row selected" : "diff-file-row"}
                  style={{ animationDelay: `${Math.min(i * 40, 320)}ms` }}
                  onClick={() => setSelected(f.file)}
                >
                  <span className="diff-file-path" title={f.file}>
                    {f.file}
                  </span>
                  <span className="diff-file-counts">
                    {f.added > 0 && <b className="add">+{f.added}</b>}
                    {f.removed > 0 && <b className="del">−{f.removed}</b>}
                    {f.isNew && <i>{tr("diff.new")}</i>}
                  </span>
                </Button>
              ))}
            </nav>

            <div className="diff-code-scroll">
              {current?.hunks.map((h, hi) => (
                <div className="diff-hunk" key={hi}>
                  <div className="diff-hunk-head">
                    <code>{h.header}</code>
                  </div>
                  <div className="diff-lines">
                    {h.lines.map((line, li) => (
                      <div
                        className={`diff-line ${line.kind}`}
                        key={li}
                        style={{ animationDelay: `${Math.min(li * 6, 300)}ms` }}
                      >
                        <span className="diff-gutter old">
                          {line.oldNo ?? ""}
                        </span>
                        <span className="diff-gutter new">
                          {line.newNo ?? ""}
                        </span>
                        <span className="diff-marker" aria-hidden="true">
                          {line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}
                        </span>
                        <code className="diff-text">{line.text || "\u00A0"}</code>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
