"use client";

import { useEffect, useMemo, useState } from "react";
import { IconStack2 } from "@tabler/icons-react";
import { CloseButton } from "./panel-controls";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  createProfileGroups,
  getCatalogSubProviders,
  type CatalogBreakdown,
  type RoutingGroup,
} from "../lib/api";

// One-click curation: "all models" (rg_todos) is a safety net, not a good
// failover group — 330 ids from every gateway lane. A profile is the same
// dynamic group narrowed to one lane (auto, alibabacloud, qwen…) and one cost
// tier (free or all). The server builds them from the live catalog, so no id
// is ever hand-written.
export default function RoutingProfilesDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (groups: RoutingGroup[]) => void;
}) {
  const [provider, setProvider] = useState("magpie");
  const [breakdown, setBreakdown] = useState<CatalogBreakdown | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [tiers, setTiers] = useState<("free" | "all")[]>(["free"]);
  const [namePrefix, setNamePrefix] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getCatalogSubProviders(provider).then(
      (res) => {
        if (!alive) return;
        setBreakdown(res);
        setLoading(false);
        setError(res.error && !res.total ? `Catalog: ${res.error}` : null);
      },
      (err) => {
        if (!alive) return;
        setLoading(false);
        setError(err instanceof Error ? err.message : "Catalog unavailable");
      },
    );
    return () => {
      alive = false;
    };
  }, [provider]);

  const lanes = useMemo(
    () => (breakdown?.subProviders ?? []).filter((l) => l.id !== "(root)"),
    [breakdown],
  );

  // What the selection will produce, so the button says exactly how many
  // groups are coming before anything is written.
  const planned = useMemo(() => {
    const chosen = picked.length ? lanes.filter((l) => picked.includes(l.id)) : lanes;
    return chosen.reduce((sum, lane) => {
      const perTier = tiers.reduce(
        (n, tier) => n + (tier === "free" ? (lane.free > 0 ? 1 : 0) : 1),
        0,
      );
      return sum + perTier;
    }, 0);
  }, [lanes, picked, tiers]);

  function toggleLane(id: string) {
    setPicked((prev) => (prev.includes(id) ? prev.filter((l) => l !== id) : [...prev, id]));
  }

  function toggleTier(tier: "free" | "all") {
    setTiers((prev) => (prev.includes(tier) ? prev.filter((t) => t !== tier) : [...prev, tier]));
  }

  function create() {
    if (!tiers.length) {
      setError("Pick at least one tier.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    createProfileGroups({
      provider: provider.trim() || "magpie",
      subProviders: picked.length ? picked : undefined,
      tiers,
      namePrefix: namePrefix.trim() || undefined,
    }).then(
      (res) => {
        setBusy(false);
        onCreated(res.groups);
        const bits = [`${res.created} created`, `${res.updated} updated`];
        if (res.skipped.length) bits.push(`${res.skipped.length} skipped`);
        setNotice(`Profiles ready: ${bits.join(", ")}.`);
      },
      (err) => {
        setBusy(false);
        setError(err instanceof Error ? err.message : "Could not create profiles");
      },
    );
  }

  const sourceLabel =
    breakdown?.source === "live"
      ? `${breakdown.total} live models · ${breakdown.free} free`
      : breakdown?.source === "cache"
        ? `${breakdown.total} cached models · ${breakdown.free} free`
        : "catalog unavailable";

  return (
    <div
      className="backdrop routing-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
        <DialogContent className="modal routing-modal" showCloseButton={false}>
        <DialogHeader className="modal-head">
          <DialogTitle><IconStack2 size={18} /> Curated profiles</DialogTitle>
          <CloseButton disabled={busy} onClick={onClose} />
        </DialogHeader>
        <DialogDescription className="sr-only">Create routing groups from catalog lanes and cost tiers.</DialogDescription>

        <p className="routing-dynamic-hint">
          One dynamic group per gateway lane and cost tier, built from the live
          catalog. Existing profiles with the same lane and tier are re-synced,
          not duplicated — pressing this twice is safe.
        </p>

        <div className="routing-add-row">
          <label className="routing-dynamic-mini">Provider</label>
          <input
            value={provider}
            onChange={(event) => setProvider(event.target.value)}
            placeholder="magpie"
            aria-label="Catalog provider"
            disabled={busy}
          />
          <label className="routing-dynamic-mini">Name prefix</label>
          <input
            value={namePrefix}
            onChange={(event) => setNamePrefix(event.target.value)}
            placeholder="optional, e.g. Magpie"
            aria-label="Profile name prefix"
            disabled={busy}
          />
        </div>

        <div className="field">
          <label>
            Tiers
            <span className="hint">free is the safe default</span>
          </label>
          <div className="routing-lane-chips">
            {(["free", "all"] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                className={`routing-lane-chip${tiers.includes(tier) ? " is-on" : ""}`}
                aria-pressed={tiers.includes(tier)}
                disabled={busy}
                onClick={() => toggleTier(tier)}
              >
                {tier === "free" ? "free only" : "all (free + paid)"}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label>
            Gateway lanes
            <span className="hint">{picked.length ? `${picked.length} picked` : "all lanes"}</span>
          </label>
          {loading ? (
            <p className="routing-empty">Reading the catalog…</p>
          ) : lanes.length === 0 ? (
            <p className="routing-empty">No lanes in the catalog right now.</p>
          ) : (
            <div className="routing-lane-chips">
              {lanes.map((lane) => {
                const on = picked.includes(lane.id);
                return (
                  <button
                    key={lane.id}
                    type="button"
                    className={`routing-lane-chip${on ? " is-on" : ""}`}
                    aria-pressed={on}
                    title={lane.sample.join(", ")}
                    disabled={busy}
                    onClick={() => toggleLane(lane.id)}
                  >
                    {lane.id}
                    <Badge variant="secondary">{lane.total}{lane.free > 0 ? ` · ${lane.free} free` : ""}</Badge>
                  </button>
                );
              })}
            </div>
          )}
          <small className="routing-dynamic-status">{sourceLabel}</small>
        </div>

        {notice && <p className="routing-notice">{notice}</p>}
        {error && <p className="chat-error">{error}</p>}

        <div className="acts">
          <div className="spacer" />
          <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={busy || loading || planned === 0}
            onClick={create}
          >
            {planned > 0 ? `Create ${planned} profile${planned === 1 ? "" : "s"}` : "Create profiles"}
          </button>
        </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
