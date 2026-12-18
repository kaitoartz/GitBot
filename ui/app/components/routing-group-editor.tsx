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
        setCatalogError(err instanceof Error ? err.message : "Catalog unavailable");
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
      setError(`${clean} is already in this group`);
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
      setError("Name the group first.");
      return;
    }
    if (dynamic) {
      const source = buildSource();
      if (!source) {
        setError("Dynamic mode needs a provider (e.g. magpie).");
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
          setError(err instanceof Error ? err.message : "Save failed");
        },
      );
      return;
    }
    if (!models.length) {
      setError("Add at least one model.");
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
          setError(`Not in the live catalog: ${list.join(", ")}`);
          return;
        }
        if (err instanceof ApiError && err.extra?.notInOpenCode) {
          const notKnown = err.extra.notInOpenCode as { provider: string; models: string[] }[];
          const list = notKnown.flatMap((u) => u.models.map((m) => `${u.provider}/${m}`));
          setError(
            `OpenCode's registry does not know: ${list.join(", ")}. Add them to ~/.config/opencode/opencode.json, or a turn on them fails with Model not found.`,
          );
          return;
        }
        setError(err instanceof Error ? err.message : "Save failed");
      },
    );
  }

  function removeGroup() {
    if (!group) return;
    if (!confirm(`Delete routing group "${group.name}"?`)) return;
    setBusy(true);
    setError(null);
    deleteRoutingGroup(group.id).then(
      () => {
        setBusy(false);
        onDeleted(group.id);
      },
      (err) => {
        setBusy(false);
        setError(err instanceof Error ? err.message : "Delete failed");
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
          `Ledger cleared. ${res.threads} thread(s) will start at ${group.models[0] ?? "the first model"}.`,
        );
      },
      (err) => {
        setBusy(false);
        setError(err instanceof Error ? err.message : "Reset failed");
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
              ? `Refreshed from ${res.group.source?.provider ?? "catalog"}: ${res.count} models.`
              : `Not dynamic — kept ${res.group.models.length} models.`,
          );
        } else {
          setNotice("Refreshed.");
        }
      },
      (err) => {
        setBusy(false);
        setError(err instanceof Error ? err.message : "Refresh failed");
      },
    );
  }

  const sourceLabel =
    catalogSource === "live"
      ? `${catalog.length} live models from Magpie`
      : catalogSource === "cache"
        ? `${catalog.length} cached models`
        : "catalog unavailable — add models manually";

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
        aria-label="Routing group"
      >
        <div className="modal-head routing-modal-head">
          <div className="routing-modal-title">
            <span className="routing-eyebrow">
              <IconRoute size={13} stroke={1.9} aria-hidden="true" /> Routing
            </span>
            <h2>{group ? "Edit routing group" : "New routing group"}</h2>
          </div>
          <CloseButton disabled={busy} onClick={onClose} />
        </div>

        <div className="routing-pane">
          <section className="routing-card">
            <header className="routing-card-head">
              <h3>General</h3>
              <p>Name the group and decide what happens when a model runs out.</p>
            </header>
            <div className="routing-card-body">
              <div className="routing-field">
                <label htmlFor="routing-name">Name</label>
                <input
                  id="routing-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Cheap fallbacks"
                  aria-label="Routing group name"
                />
              </div>

              <div className="routing-field">
                <span className="routing-field-label">When a model runs out</span>
                <div className="routing-segmented" role="radiogroup" aria-label="When a model runs out">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={onError === "rotate"}
                    className={onError === "rotate" ? "is-active" : ""}
                    disabled={busy}
                    onClick={() => setOnError("rotate")}
                  >
                    Move to the next model
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={onError === "fail"}
                    className={onError === "fail" ? "is-active" : ""}
                    disabled={busy}
                    onClick={() => setOnError("fail")}
                  >
                    Stop the turn
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className={`routing-card routing-dynamic${dynamic ? " is-active" : ""}`}>
            <div className="routing-card-head routing-toggle-head">
              <div>
                <h3>Dynamic catalog</h3>
                <p>
                  The server pulls the model list from the provider&rsquo;s live /v1/models on
                  save, on refresh, and at startup — so the group never holds stale ids.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={dynamic}
                aria-label="Pull models from the provider catalog"
                className={`model-switch${dynamic ? " is-on" : ""}`}
                disabled={busy}
                onClick={() => setDynamic((value) => !value)}
              >
                <span />
              </button>
            </div>
            {dynamic && (
              <div className="routing-card-body routing-dynamic-fields">
                <div className="routing-field-grid">
                  <div className="routing-field">
                    <label htmlFor="routing-provider">Provider</label>
                    <input
                      id="routing-provider"
                      value={srcProvider}
                      onChange={(event) => setSrcProvider(event.target.value)}
                      placeholder="magpie"
                      aria-label="Catalog provider"
                      disabled={busy}
                    />
                  </div>
                  <div className="routing-field">
                    <label htmlFor="routing-include">Include (regex)</label>
                    <input
                      id="routing-include"
                      value={srcInclude}
                      onChange={(event) => setSrcInclude(event.target.value)}
                      placeholder="^auto/"
                      aria-label="Include filter regex"
                      disabled={busy}
                    />
                  </div>
                  <div className="routing-field">
                    <label htmlFor="routing-exclude">Exclude (regex)</label>
                    <input
                      id="routing-exclude"
                      value={srcExclude}
                      onChange={(event) => setSrcExclude(event.target.value)}
                      placeholder="pre-mock_"
                      aria-label="Exclude filter regex"
                      disabled={busy}
                    />
                  </div>
                </div>

                {lanes.length > 0 && (
                  <div className="routing-lanes">
                    <p className="routing-dynamic-hint">
                      Gateway lanes — leave empty to use every model. Pick one or two to keep the
                      group small and same-family.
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
                            <span className="routing-lane-name">{lane.id}</span>
                            <small>
                              {lane.total}
                              {lane.free > 0 ? ` · ${lane.free} free` : ""}
                            </small>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="routing-options-row">
                  <label className="routing-switch-label">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={srcOnlyFree}
                      aria-label="Only free models"
                      className={`model-switch${srcOnlyFree ? " is-on" : ""}`}
                      disabled={busy}
                      onClick={() => setSrcOnlyFree((value) => !value)}
                    >
                      <span />
                    </button>
                    <span>Only free models</span>
                  </label>
                  {group?.sourceStatus && (
                    <span className="routing-dynamic-status">
                      {group.sourceStatus.error ? (
                        <>last refresh failed: {group.sourceStatus.error}</>
                      ) : (
                        <>
                          {group.sourceStatus.count} models
                          {group.sourceStatus.skipped
                            ? ` · ${group.sourceStatus.skipped} dropped (not in OpenCode)`
                            : ""}{" "}
                          · refreshed {new Date(group.sourceStatus.at).toLocaleTimeString()}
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
                      <IconRefresh size={15} /> Refresh now
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {dynamic ? (
            <section className="routing-card">
              <header className="routing-card-head">
                <h3>Current snapshot</h3>
                <p>{models.length} model{models.length === 1 ? "" : "s"} from last refresh</p>
              </header>
              <div className="routing-card-body">
                <p className="routing-empty">
                  {models.length
                    ? "Models pulled from the catalog. Save to re-sync, or turn off Dynamic catalog to edit the list by hand."
                    : "No snapshot yet. Save to pull the list from the catalog."}
                </p>
                {catalog.length > 0 && (
                  <small
                    className={
                      dynamicPreview.count === 0 ? "field-warn" : "routing-dynamic-status"
                    }
                  >
                    Current filters match {dynamicPreview.count} of {catalog.length} live models
                    {dynamicPreview.unknown > 0
                      ? ` · ${dynamicPreview.unknown} not in OpenCode's registry will be dropped`
                      : ""}
                    .
                  </small>
                )}
                {models.length > 0 && (
                  <details className="routing-snapshot">
                    <summary>Preview {models.length} models</summary>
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
                  <h3>Models</h3>
                  <p>Order is failover order — the first entry is active.</p>
                </header>
                <div className="routing-card-body">
                  {deadRefs.size > 0 && (
                    <small className="field-warn">
                      {deadRefs.size} saved {deadRefs.size === 1 ? "model is" : "models are"} not in
                      OpenCode&rsquo;s registry: turns on {deadRefs.size === 1 ? "it" : "them"} fail
                      with <code>Model not found</code>. Remove or replace before the next failure.
                    </small>
                  )}
                  {models.length === 0 ? (
                    <p className="routing-empty">No models yet. Add one from the catalog below.</p>
                  ) : (
                    <div className="routing-model-list">
                      {models.map((ref, index) => {
                        const spent = group?.spentToday?.[ref] ?? 0;
                        const vision = catalog.find((m) => m.ref === ref)?.image;
                        return (
                          <div className="routing-model-row" key={ref}>
                            <span className="routing-model-order">{index + 1}</span>
                            <div className="routing-model-main">
                              <code>{ref}</code>
                              <small>
                                {deadRefs.has(ref) ? "not in OpenCode · " : ""}
                                {vision ? "vision · " : ""}
                                {spent > 0
                                  ? `${spent.toLocaleString()} tokens today`
                                  : "not used today"}
                                {budgets[ref]
                                  ? ` · budget ${Number(budgets[ref]).toLocaleString()}`
                                  : ""}
                              </small>
                            </div>
                            <input
                              className="routing-model-budget"
                              type="number"
                              min={1}
                              step={1}
                              value={budgets[ref] ?? ""}
                              placeholder="budget"
                              title="Daily token budget (optional)"
                              aria-label={`Daily token budget for ${ref}`}
                              onChange={(event) => setBudget(ref, event.target.value)}
                            />
                            <button
                              type="button"
                              className="icon-btn"
                              title="Move up"
                              aria-label={`Move ${ref} up`}
                              disabled={busy || index === 0}
                              onClick={() => move(index, -1)}
                            >
                              <IconArrowUp size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              title="Move down"
                              aria-label={`Move ${ref} down`}
                              disabled={busy || index === models.length - 1}
                              onClick={() => move(index, 1)}
                            >
                              <IconArrowDown size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              title="Remove"
                              aria-label={`Remove ${ref}`}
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
                  <h3>Add a model</h3>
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
                      ariaLabel="Add model to the group"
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
                      <IconPlus size={15} /> Add
                    </button>
                  </div>
                  {catalogError && <small className="field-warn">Catalog: {catalogError}</small>}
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
                  Delete
                </button>
                <button type="button" className="btn-ghost" disabled={busy} onClick={resetLedger}>
                  <IconRefresh size={15} /> Reset ledger
                </button>
              </>
            )}
            <div className="spacer" />
            <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy || !name.trim() || (dynamic ? !srcProvider.trim() : !models.length)}
              onClick={save}
            >
              {group ? "Save group" : "Create group"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
