"use client";

import { useEffect, useMemo, useState } from "react";
import {
  IconArrowDown,
  IconArrowUp,
  IconPlus,
  IconRefresh,
  IconRoute,
  IconTrash,
} from "@tabler/icons-react";
import { CloseButton } from "./panel-controls";
import ModelCombobox from "./model-combobox";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  ApiError,
  createRoutingGroup,
  deleteRoutingGroup,
  getCatalogSubProviders,
  getModelCatalog,
  patchRoutingGroup,
  refreshRoutingGroup,
  resetRoutingGroup,
  type CatalogModel,
  type CatalogSubProvider,
  type GroupSource,
  type RoutingGroup,
} from "../lib/api";
import { t, useLocale, type MessageKey } from "../lib/locale";

// Editor for one routing group: an ordered list of provider/model entries.
// Order is failover order (first entry is active). Budgets are optional and
// only used by the proactive skip in the server.
export default function RoutingGroupEditor({
  group,
  onClose,
  onSaved,
  onDeleted,
}: {
  group: RoutingGroup | null;
  onClose: () => void;
  onSaved: (group: RoutingGroup) => void;
  onDeleted: (id: string) => void;
}) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const [name, setName] = useState(group?.name ?? "");
  const [models, setModels] = useState<string[]>(group?.models ?? []);
  const [budgets, setBudgets] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const [ref, value] of Object.entries(group?.dailyTokenBudgets ?? {})) {
      out[ref] = String(value);
    }
    return out;
  });
  const [onError, setOnError] = useState<"rotate" | "fail">(group?.onError ?? "rotate");
  // Dynamic mode: the server pulls models[] from the provider's live catalog
  // on save, refresh, and at startup. The editor hides the manual list then.
  const [dynamic, setDynamic] = useState<boolean>(!!group?.source);
  const [srcProvider, setSrcProvider] = useState<string>(() => {
    if (group?.source?.provider) return group.source.provider;
    const first = group?.models?.[0];
    if (first && !first.startsWith("group:")) {
      const slash = first.indexOf("/");
      if (slash > 0) return first.slice(0, slash);
    }
    return "magpie";
  });
  const catalogProvider = srcProvider.trim() || "magpie";
  const [srcLanes, setSrcLanes] = useState<string[]>(group?.source?.subProviders ?? []);
  const [lanes, setLanes] = useState<CatalogSubProvider[]>([]);
  const [srcInclude, setSrcInclude] = useState<string>(group?.source?.include ?? "");
  const [srcExclude, setSrcExclude] = useState<string>(group?.source?.exclude ?? "");
  const [srcOnlyFree, setSrcOnlyFree] = useState<boolean>(!!group?.source?.onlyFree);
  const [catalog, setCatalog] = useState<CatalogModel[]>([]);
  const [catalogSource, setCatalogSource] = useState<string>("");
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setCatalog([]);
    setCatalogError(null);
    getModelCatalog(catalogProvider).then(
      (res) => {
        if (!alive) return;
        setCatalog(res.models);
        setCatalogSource(res.source);
        setCatalogError(res.error ?? null);
      },
      (err) => {
        if (!alive) return;
        setCatalogSource("unavailable");
        setCatalogError(err instanceof Error ? err.message : tr("routing.catalogUnavailable"));
      },
    );
    getCatalogSubProviders(catalogProvider).then(
      (res) => {
        if (alive) setLanes(res.subProviders.filter((l) => l.id !== "(root)"));
      },
      () => {
        // Lane chips are a convenience: no breakdown, no chips, manual filters
        // still work.
      },
    );
    return () => {
      alive = false;
    };
  }, [catalogProvider]);

  // Mirrors the server's filters so the editor can say "→ 12 models" before
  // saving, instead of the user discovering the count after a round trip.
  // Also counts the ids OpenCode's registry does not know: the server drops
  // those on save, so the preview must not promise them.
  const dynamicPreview = useMemo(() => {
    let entries = catalog.slice();
    if (srcLanes.length) {
      const wanted = new Set(srcLanes.map((l) => l.toLowerCase()));
      entries = entries.filter((m) => {
        const slash = m.id.indexOf("/");
        return wanted.has((slash > 0 ? m.id.slice(0, slash) : "").toLowerCase());
      });
    }
    if (srcOnlyFree) entries = entries.filter((m) => /(^|\/)free|[:\-]free$|\/free\b/i.test(m.id));
    const safe = (p: string) => {
      try {
        return p.trim() ? new RegExp(p, "i") : null;
      } catch {
        return null;
      }
    };
    const inc = safe(srcInclude);
    if (inc) entries = entries.filter((m) => inc.test(m.id));
    const exc = safe(srcExclude);
    if (exc) entries = entries.filter((m) => !exc.test(m.id));
    return {
      count: entries.length,
      unknown: entries.filter((m) => m.known === false).length,
    };
  }, [catalog, srcLanes, srcOnlyFree, srcInclude, srcExclude]);

  function addRef(ref: string) {
    let clean = ref.trim();
    if (!clean) return;
    // A typed id without a provider segment ("glm-5.3") gets the configured
    // provider, so the common slip does not have to be redone by hand.
    if (!clean.includes("/") && !clean.startsWith("group:")) clean = `${catalogProvider}/${clean}`;
    if (models.includes(clean)) {
      setError(`${clean} ${tr("routing.modelAlreadyAdded")}`);
      return;
    }
    setError(null);
    setModels((prev) => [...prev, clean]);
  }

  function move(index: number, delta: number) {
    setModels((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function remove(ref: string) {
    setModels((prev) => prev.filter((m) => m !== ref));
    setBudgets((prev) => {
      const next = { ...prev };
      delete next[ref];
      return next;
    });
  }

  function setBudget(ref: string, value: string) {
    setBudgets((prev) => {
      const next = { ...prev };
      if (value.trim()) next[ref] = value;
      else delete next[ref];
      return next;
    });
  }

  function buildSource(): GroupSource | null {
    const provider = srcProvider.trim();
    if (!provider) return null;
    const src: GroupSource = { provider };
    if (srcLanes.length) src.subProviders = srcLanes;
    if (srcInclude.trim()) src.include = srcInclude.trim();
    if (srcExclude.trim()) src.exclude = srcExclude.trim();
    if (srcOnlyFree) src.onlyFree = true;
    return src;
  }

  function toggleLane(id: string) {
    setSrcLanes((prev) =>
      prev.includes(id) ? prev.filter((l) => l !== id) : [...prev, id],
    );
  }

  function save() {
    if (!name.trim()) {
      setError(tr("routing.nameRequired"));
      return;
    }
    if (dynamic) {
      const source = buildSource();
      if (!source) {
        setError(tr("routing.dynamicProviderRequired"));
        return;
      }
      setBusy(true);
      setError(null);
      const body = { name: name.trim(), onError, source };
      const request = group
        ? patchRoutingGroup(group.id, body)
        : createRoutingGroup(body);
      request.then(
        (res) => {
          setBusy(false);
          onSaved({ ...res.group, spentToday: group?.spentToday ?? {} });
        },
        (err) => {
          setBusy(false);
          setError(err instanceof Error ? err.message : tr("routing.saveFailed"));
        },
      );
      return;
    }
    if (!models.length) {
      setError(tr("routing.addModelRequired"));
      return;
    }
    const narrowing: Record<string, number> = {};
    for (const [ref, raw] of Object.entries(budgets)) {
      const value = Number(raw);
      if (Number.isFinite(value) && value > 0) narrowing[ref] = Math.round(value);
    }
    setBusy(true);
    setError(null);
    const body = {
      name: name.trim(),
      models,
      onError,
      dailyTokenBudgets: narrowing,
      // Clear source: switching back to static keeps the current snapshot.
      source: null,
    };
    const request = group
      ? patchRoutingGroup(group.id, body)
      : createRoutingGroup(body);
    request.then(
      (res) => {
        setBusy(false);
        onSaved({ ...res.group, spentToday: group?.spentToday ?? {} });
      },
      (err) => {
        setBusy(false);
        if (err instanceof ApiError && err.extra?.unknown) {
          const unknown = err.extra.unknown as { provider: string; models: string[] }[];
          const list = unknown.flatMap((u) => u.models.map((m) => `${u.provider}/${m}`));
          setError(`${tr("routing.notLiveCatalog")} ${list.join(", ")}`);
          return;
        }
        if (err instanceof ApiError && err.extra?.notInOpenCode) {
          const notKnown = err.extra.notInOpenCode as { provider: string; models: string[] }[];
          const list = notKnown.flatMap((u) => u.models.map((m) => `${u.provider}/${m}`));
          setError(
            `${tr("routing.registryUnknown")} ${list.join(", ")}. ${tr("routing.registryAction")}`,
          );
          return;
        }
        setError(err instanceof Error ? err.message : tr("routing.saveFailed"));
      },
    );
  }

  function removeGroup() {
    if (!group) return;
    if (!confirm(`${tr("routing.deleteConfirm")} "${group.name}"?`)) return;
    setBusy(true);
    setError(null);
    deleteRoutingGroup(group.id).then(
      () => {
        setBusy(false);
        onDeleted(group.id);
      },
      (err) => {
        setBusy(false);
        setError(err instanceof Error ? err.message : tr("routing.deleteFailed"));
      },
    );
  }

  function resetLedger() {
    if (!group) return;
    setBusy(true);
    setError(null);
    resetRoutingGroup(group.id).then(
      (res) => {
        setBusy(false);
        setNotice(
          `${tr("routing.ledgerCleared")} ${res.threads} ${tr("routing.threadsWillStart")} ${group.models[0] ?? "the first model"}.`,
        );
      },
      (err) => {
        setBusy(false);
        setError(err instanceof Error ? err.message : tr("routing.resetFailed"));
      },
    );
  }

  function refreshNow() {
    if (!group) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    refreshRoutingGroup(group.id).then(
      (res) => {
        setBusy(false);
        if (res.group) {
          // Keep the editor in sync: the server's snapshot is now truth.
          setModels(res.group.models);
          onSaved({ ...res.group, spentToday: group.spentToday ?? {} });
          setNotice(
            res.refreshed
              ? `${tr("routing.refreshedFrom")} ${res.group.source?.provider ?? "catalog"}: ${res.count} ${tr("routing.modelsPeriod")}`
              : `${tr("routing.notDynamicKept")} ${res.group.models.length} ${tr("routing.modelsPeriod")}`,
          );
        } else {
          setNotice(tr("routing.refreshedNotice"));
        }
      },
      (err) => {
        setBusy(false);
        setError(err instanceof Error ? err.message : tr("routing.refreshFailedError"));
      },
    );
  }

  const sourceLabel =
    catalogSource === "live"
      ? `${catalog.length} ${tr("routing.liveModelsMagpie")}`
      : catalogSource === "cache"
        ? `${catalog.length} ${tr("routing.cachedModels")}`
        : tr("routing.catalogManual");

  // Saved refs OpenCode never registered: each one is a dead failover hop.
  const deadRefs = new Set(
    (group?.notInOpenCode ?? []).flatMap((u) => u.models.map((m) => `${u.provider}/${m}`)),
  );

  return (
    <div
      className="backdrop routing-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="modal routing-modal gb-routing-modal"
        role="dialog"
        aria-modal="true"
        aria-label={tr("routing.group")}
      >
        <div className="modal-head routing-modal-head">
          <div className="routing-modal-title">
            <span className="routing-eyebrow">
              <IconRoute size={13} stroke={1.9} aria-hidden="true" /> {tr("routing.routing")}
            </span>
            <h2>{group ? tr("routing.editGroup") : tr("routing.newGroup")}</h2>
          </div>
          <CloseButton disabled={busy} onClick={onClose} />
        </div>

        <div className="routing-pane">
          <section className="routing-card">
            <header className="routing-card-head">
              <h3>{tr("nav.general")}</h3>
              <p>{tr("routing.generalDesc")}</p>
            </header>
            <div className="routing-card-body">
              <div className="routing-field">
                <label htmlFor="routing-name">{tr("routing.name")}</label>
                <input
                  id="routing-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={tr("routing.namePlaceholder")}
                  aria-label={tr("routing.groupName")}
                />
              </div>

              <div className="routing-field">
                <span className="routing-field-label">{tr("routing.modelRunsOut")}</span>
                <div className="routing-segmented" role="radiogroup" aria-label={tr("routing.modelRunsOut")}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={onError === "rotate"}
                    className={onError === "rotate" ? "is-active" : ""}
                    disabled={busy}
                    onClick={() => setOnError("rotate")}
                  >
                    {tr("routing.nextModel")}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={onError === "fail"}
                    className={onError === "fail" ? "is-active" : ""}
                    disabled={busy}
                    onClick={() => setOnError("fail")}
                  >
                    {tr("routing.stopTurn")}
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className={`routing-card routing-dynamic${dynamic ? " is-active" : ""}`}>
            <div className="routing-card-head routing-toggle-head">
              <div>
                <h3>{tr("routing.dynamicCatalog")}</h3>
                <p>
                  {tr("routing.dynamicDesc")}
                </p>
              </div>
              <Switch checked={dynamic} onCheckedChange={setDynamic} aria-label={tr("routing.pullProviderCatalog")} disabled={busy} />
            </div>
            {dynamic && (
              <div className="routing-card-body routing-dynamic-fields">
                <div className="routing-field-grid">
                  <div className="routing-field">
                    <label htmlFor="routing-provider">{tr("routing.provider")}</label>
                    <input
                      id="routing-provider"
                      value={srcProvider}
                      onChange={(event) => setSrcProvider(event.target.value)}
                      placeholder="magpie"
                      aria-label={tr("routing.catalogProvider")}
                      disabled={busy}
                    />
                  </div>
                  <div className="routing-field">
                    <label htmlFor="routing-include">{tr("routing.includeRegex")}</label>
                    <input
                      id="routing-include"
                      value={srcInclude}
                      onChange={(event) => setSrcInclude(event.target.value)}
                      placeholder="^auto/"
                      aria-label={tr("routing.includeFilterRegex")}
                      disabled={busy}
                    />
                  </div>
                  <div className="routing-field">
                    <label htmlFor="routing-exclude">{tr("routing.excludeRegex")}</label>
                    <input
                      id="routing-exclude"
                      value={srcExclude}
                      onChange={(event) => setSrcExclude(event.target.value)}
                      placeholder="pre-mock_"
                      aria-label={tr("routing.excludeFilterRegex")}
                      disabled={busy}
                    />
                  </div>
                </div>

                {lanes.length > 0 && (
                  <div className="routing-lanes">
                    <p className="routing-dynamic-hint">
                      {tr("routing.gatewayHint")}
                    </p>
                    <div className="routing-lane-chips">
                      {lanes.map((lane) => {
                        const on = srcLanes.includes(lane.id);
                        return (
                          <button
                            key={lane.id}
                            type="button"
                            className={`routing-lane-chip${on ? " is-on" : ""}`}
                            disabled={busy}
                            aria-pressed={on}
                            title={lane.sample.join(", ")}
                            onClick={() => toggleLane(lane.id)}
                          >
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger render={<span className="routing-lane-name" tabIndex={0} />}>{lane.id}</TooltipTrigger>
                                <TooltipContent>{lane.sample.join(", ")}</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                            <Badge variant="secondary">{lane.total}{lane.free > 0 ? ` · ${lane.free} ${tr("routing.free")}` : ""}</Badge>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="routing-options-row">
                  <label className="routing-switch-label">
                    <Switch checked={srcOnlyFree} onCheckedChange={setSrcOnlyFree} aria-label={tr("routing.onlyFreeModels")} disabled={busy} />
                    <span>{tr("routing.onlyFreeModels")}</span>
                  </label>
                  {group?.sourceStatus && (
                    <span className="routing-dynamic-status">
                      {group.sourceStatus.error ? (
                        <>{tr("routing.refreshFailed")}: {group.sourceStatus.error}</>
                      ) : (
                        <>
                          {group.sourceStatus.count} {tr("routing.models")}
                          {group.sourceStatus.skipped
                            ? ` · ${group.sourceStatus.skipped} ${tr("routing.droppedNotOpenCode")}`
                            : ""}{" "}
                          · {tr("routing.refreshed")} {new Date(group.sourceStatus.at).toLocaleTimeString(locale)}
                        </>
                      )}
                    </span>
                  )}
                  {group && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={refreshNow}
                    >
                      <IconRefresh size={15} /> {tr("routing.refreshNow")}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {dynamic ? (
            <section className="routing-card">
              <header className="routing-card-head">
                <h3>{tr("routing.currentSnapshot")}</h3>
                <p>{models.length} {models.length === 1 ? tr("routing.modelSingular") : tr("routing.models")} {tr("routing.fromLastRefresh")}</p>
              </header>
              <div className="routing-card-body">
                <p className="routing-empty">
                  {models.length
                    ? tr("routing.snapshotReady")
                    : tr("routing.noSnapshot")}
                </p>
                {catalog.length > 0 && (
                  <small
                    className={
                      dynamicPreview.count === 0 ? "field-warn" : "routing-dynamic-status"
                    }
                  >
                    {tr("routing.filtersMatch")} {dynamicPreview.count} {tr("routing.of")} {catalog.length} {tr("routing.liveModels")}
                    {dynamicPreview.unknown > 0
                      ? ` · ${dynamicPreview.unknown} ${tr("routing.unknownWillDrop")}`
                      : ""}
                    .
                  </small>
                )}
                {models.length > 0 && (
                  <details className="routing-snapshot">
                    <summary>{tr("routing.previewModels")} {models.length}</summary>
                    <div className="routing-snapshot-list">
                      {models.map((ref) => (
                        <code key={ref}>{ref}</code>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            </section>
          ) : (
            <>
              <section className="routing-card">
                <header className="routing-card-head">
                  <h3>{tr("chat.models")}</h3>
                  <p>{tr("routing.orderFailover")}</p>
                </header>
                <div className="routing-card-body">
                  {deadRefs.size > 0 && (
                    <small className="field-warn">
                      {deadRefs.size} {deadRefs.size === 1 ? tr("routing.savedModel") : tr("routing.savedModels")} {tr("routing.notOpenCodeRegistry")} <code>Model not found</code>. {tr("routing.removeOrReplace")}
                    </small>
                  )}
                  {models.length === 0 ? (
                    <p className="routing-empty">{tr("routing.noModelsAddCatalog")}</p>
                  ) : (
                    <div className="routing-model-list">
                      {models.map((ref, index) => {
                        const spent = group?.spentToday?.[ref] ?? 0;
                        const vision = catalog.find((m) => m.ref === ref)?.image;
                        return (
                          <div className="routing-model-row" key={ref}>
                            <span className="routing-model-order">{index + 1}</span>
                            <div className="routing-model-main">
                              <TooltipProvider><Tooltip><TooltipTrigger render={<code tabIndex={0} className="routing-model-ref" />}>{ref}</TooltipTrigger><TooltipContent>{ref}</TooltipContent></Tooltip></TooltipProvider>
                              <small>
                                {deadRefs.has(ref) ? `${tr("model.notInOpenCode")} · ` : ""}
                                {vision ? `${tr("model.vision")} · ` : ""}
                                {spent > 0
                                  ? `${spent.toLocaleString(locale)} ${tr("routing.tokensToday")}`
                                  : tr("routing.notUsedToday")}
                                {budgets[ref]
                                  ? ` · ${tr("routing.budgetLabel")} ${Number(budgets[ref]).toLocaleString(locale)}`
                                  : ""}
                              </small>
                            </div>
                            <input
                              className="routing-model-budget"
                              type="number"
                              min={1}
                              step={1}
                              value={budgets[ref] ?? ""}
                              placeholder={tr("routing.budgetLabel")}
                              title={tr("routing.dailyBudgetOptional")}
                              aria-label={`${tr("routing.dailyBudgetFor")} ${ref}`}
                              onChange={(event) => setBudget(ref, event.target.value)}
                            />
                            <button
                              type="button"
                              className="icon-btn"
                              title={tr("routing.moveUp")}
                              aria-label={`${tr("routing.moveModelUp")} ${ref}`}
                              disabled={busy || index === 0}
                              onClick={() => move(index, -1)}
                            >
                              <IconArrowUp size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              title={tr("routing.moveDown")}
                              aria-label={`${tr("routing.moveModelDown")} ${ref}`}
                              disabled={busy || index === models.length - 1}
                              onClick={() => move(index, 1)}
                            >
                              <IconArrowDown size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              title={tr("chat.remove")}
                              aria-label={`${tr("routing.removeModel")} ${ref}`}
                              disabled={busy}
                              onClick={() => remove(ref)}
                            >
                              <IconTrash size={15} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              <section className="routing-card routing-add">
                <header className="routing-card-head">
                  <h3>{tr("routing.addModel")}</h3>
                  <p>{sourceLabel}</p>
                </header>
                <div className="routing-card-body">
                  <div className="routing-add-row">
                    <ModelCombobox
                      value={filter}
                      onChange={setFilter}
                      provider={catalogProvider}
                      onPick={(ref) => {
                        addRef(ref);
                        setFilter("");
                      }}
                      placeholder="Search the live catalog, or type provider/model"
                      ariaLabel={tr("routing.addModelToGroup")}
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy || !filter.trim()}
                      onClick={() => {
                        addRef(filter);
                        setFilter("");
                      }}
                    >
                      <IconPlus size={15} /> {tr("routing.add")}
                    </button>
                  </div>
                  {catalogError && <small className="field-warn">{tr("routing.catalogError")}: {catalogError}</small>}
                </div>
              </section>
            </>
          )}

          {notice && <p className="routing-notice">{notice}</p>}
          {error && <p className="chat-error">{error}</p>}

          <div className="acts routing-acts">
            {group && (
              <>
                <button type="button" className="btn-danger" disabled={busy} onClick={removeGroup}>
                  {tr("delete.delete")}
                </button>
                <button type="button" className="btn-ghost" disabled={busy} onClick={resetLedger}>
                  <IconRefresh size={15} /> {tr("routing.resetLedger")}
                </button>
              </>
            )}
            <div className="spacer" />
            <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
              {tr("delete.cancel")}
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy || !name.trim() || (dynamic ? !srcProvider.trim() : !models.length)}
              onClick={save}
            >
              {group ? tr("routing.saveGroup") : tr("routing.createGroup")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
