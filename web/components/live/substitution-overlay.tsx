"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PlayerWithUser } from "@/types/database";
import type { DerivedPlayerStats } from "@/lib/live/derive-stats";
import { formatMinutes } from "@/lib/live/minutes";
import { liveName } from "@/lib/live/player-name";
import { CourtLines, COURT_VIEW_H, COURT_VIEW_W } from "./shot-court";
import { MONO, SANS } from "./tokens";

interface Props {
  onCourt: PlayerWithUser[];
  bench: PlayerWithUser[];
  derivedStats: Map<string, DerivedPlayerStats>;
  recording: boolean;
  onSubstitute: (inId: string, outId: string) => Promise<void>;
  onSetLineup: (ids: string[]) => Promise<boolean>;
  onClose: () => void;
}

/**
 * Basketball positions on the half court (basket at the top), as % of court width/height:
 * 1 point guard (top of the key), 2 shooting guard (right wing), 3 small forward (left wing),
 * 4 power forward (right elbow), 5 centre (left block).
 */
const POSITIONS: { n: number; label: string; x: number; y: number }[] = [
  { n: 1, label: "Base", x: 50, y: 78 },
  { n: 2, label: "Extremo-base", x: 85, y: 56 },
  { n: 3, label: "Extremo", x: 15, y: 56 },
  { n: 4, label: "Ala-pivô", x: 69, y: 36 },
  { n: 5, label: "Pivô", x: 31, y: 20 },
];

const DRAG_THRESHOLD = 10;
const COURT_RATIO = COURT_VIEW_W / COURT_VIEW_H;

type Slots = (string | null)[];

/** Bench blocks, one per natural position (order follows the court: 1, 2-3, 4-5). */
const BENCH_GROUPS: { key: string; label: string; hint: string }[] = [
  { key: "base", label: "BASES", hint: "pos. 1" },
  { key: "extremo", label: "EXTREMOS", hint: "pos. 2–3" },
  { key: "poste", label: "POSTES", hint: "pos. 4–5" },
  { key: "none", label: "SEM POSIÇÃO", hint: "" },
];

function benchGroupKey(p: PlayerWithUser): string {
  return p.position && NATURAL[p.position] ? p.position : "none";
}

/**
 * Natural positions → slot indexes (0 = position 1 … 4 = position 5).
 * base → 1; extremo → 2/3; poste → 4/5. `primary` are the slots a player naturally fits;
 * `fallback` is the order used when those are taken (nearest positions first).
 */
const NATURAL: Record<string, { primary: number[]; fallback: number[] }> = {
  base: { primary: [0], fallback: [0, 1, 2, 3, 4] },
  extremo: { primary: [1, 2], fallback: [1, 2, 0, 3, 4] },
  poste: { primary: [3, 4], fallback: [4, 3, 2, 1, 0] },
};
const NO_POSITION = { primary: [] as number[], fallback: [0, 1, 2, 3, 4] };

function naturalOf(p: PlayerWithUser) {
  return (p.position && NATURAL[p.position]) || NO_POSITION;
}

/** First free slot for a player, honouring their natural position first. */
function pickSlot(p: PlayerWithUser, slots: Slots): number {
  const nat = naturalOf(p);
  for (const i of nat.primary) if (slots[i] === null) return i;
  for (const i of nat.fallback) if (slots[i] === null) return i;
  return -1;
}

/** Spreads the players over positions 1–5 by natural position (base, extremo, poste). */
function initialSlots(onCourt: PlayerWithUser[]): Slots {
  const slots: Slots = [null, null, null, null, null];
  const players = onCourt.slice(0, 5);
  // Pass 1: players with a known position take a slot that naturally fits them.
  const rest: PlayerWithUser[] = [];
  for (const p of players) {
    const idx = naturalOf(p).primary.find((i) => slots[i] === null);
    if (idx === undefined) rest.push(p); else slots[idx] = p.user_id;
  }
  // Pass 2: everyone else goes to the nearest free slot (players without a position last).
  rest.sort((a, b) => Number(!a.position) - Number(!b.position));
  for (const p of rest) {
    const idx = pickSlot(p, slots);
    if (idx !== -1) slots[idx] = p.user_id;
  }
  return slots;
}

/**
 * Full-screen substitution screen on a basketball half court, players spread over positions 1–5.
 * Drag a bench chip onto a position (or tap the chip, then the position) to substitute — the
 * incoming player takes the position of the one leaving. Tap an on-court player and then another
 * position to swap their positions. Tap stays available because real drag-and-drop on a tablet,
 * in a noisy gym with a stressed scorer, is less reliable than two deliberate taps.
 */
export function SubstitutionOverlay({ onCourt, bench, derivedStats, recording, onSubstitute, onSetLineup, onClose }: Props) {
  const [armed, setArmed] = useState<string | null>(null);
  const [swapFrom, setSwapFrom] = useState<number | null>(null);
  const [slots, setSlots] = useState<Slots>(() => initialSlots(onCourt));
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const [courtSize, setCourtSize] = useState<{ w: number; h: number } | null>(null);
  const [hoverPos, setHoverPos] = useState<number | null>(null);
  const [wide, setWide] = useState(true);
  const dragCandidate = useRef<{ id: string; startX: number; startY: number; dragging: boolean } | null>(null);
  const slotRefs = useRef<(HTMLDivElement | null)[]>([null, null, null, null, null]);
  const areaRef = useRef<HTMLDivElement>(null);
  // Where an incoming player should land once the lineup update arrives (playerId → position index).
  const pendingPos = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 720px)");
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Fit the half court (fixed aspect ratio) inside the available area.
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    function fit() {
      const r = el!.getBoundingClientRect();
      const w = Math.min(r.width, r.height * COURT_RATIO);
      setCourtSize({ w, h: w / COURT_RATIO });
    }
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wide]);

  // Keep positions in sync with who is actually on court: leavers free their position,
  // newcomers take the position they were dropped on (or the first free one).
  const courtKey = onCourt.map((p) => p.user_id).join(",");
  useEffect(() => {
    const ids = new Set(onCourt.map((p) => p.user_id));
    setSlots((prev) => {
      const next: Slots = prev.map((id) => (id && ids.has(id) ? id : null));
      const placed = new Set(next.filter(Boolean) as string[]);
      for (const p of onCourt) {
        if (placed.has(p.user_id)) continue;
        const want = pendingPos.current.get(p.user_id);
        const idx = want !== undefined && next[want] === null ? want : pickSlot(p, next);
        if (idx === -1) continue;
        next[idx] = p.user_id;
        placed.add(p.user_id);
      }
      pendingPos.current.clear();
      return next.some((id, i) => id !== prev[i]) ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courtKey]);

  const playerById = new Map(onCourt.map((p) => [p.user_id, p]));

  function hitPosition(clientX: number, clientY: number): number | null {
    for (let i = 0; i < slotRefs.current.length; i++) {
      const el = slotRefs.current[i];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) return i;
    }
    return null;
  }

  /** Bench player goes onto position `pos`: substitutes whoever is there, or fills an empty position. */
  function placeBenchPlayer(inId: string, pos: number) {
    if (recording || pos < 0) return;
    const occupant = slots[pos];
    pendingPos.current.set(inId, pos);
    if (occupant) {
      onSubstitute(inId, occupant);
    } else if (onCourt.length < 5) {
      onSetLineup([...onCourt.map((p) => p.user_id), inId]);
    }
    setArmed(null);
  }

  function handleBenchPointerDown(id: string, e: React.PointerEvent) {
    if (recording) return;
    dragCandidate.current = { id, startX: e.clientX, startY: e.clientY, dragging: false };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }

  function handleBenchPointerMove(e: React.PointerEvent) {
    const cand = dragCandidate.current;
    if (!cand) return;
    const dx = e.clientX - cand.startX;
    const dy = e.clientY - cand.startY;
    if (!cand.dragging && Math.hypot(dx, dy) > DRAG_THRESHOLD) cand.dragging = true;
    if (cand.dragging) {
      setDrag({ id: cand.id, x: e.clientX, y: e.clientY });
      setHoverPos(hitPosition(e.clientX, e.clientY));
    }
  }

  function handleBenchPointerUp(e: React.PointerEvent) {
    const cand = dragCandidate.current;
    dragCandidate.current = null;
    if (!cand) return;
    setSwapFrom(null);
    if (cand.dragging) {
      setDrag(null);
      setHoverPos(null);
      const pos = hitPosition(e.clientX, e.clientY);
      if (pos !== null) placeBenchPlayer(cand.id, pos);
    } else {
      // Plain tap: add straight onto the free position that suits them best, or arm this bench player.
      if (onCourt.length < 5) {
        const benchPlayer = bench.find((p) => p.user_id === cand.id);
        placeBenchPlayer(cand.id, benchPlayer ? pickSlot(benchPlayer, slots) : slots.indexOf(null));
      } else {
        setArmed((prev) => (prev === cand.id ? null : cand.id));
      }
    }
  }

  function handlePositionTap(pos: number) {
    if (armed) {
      placeBenchPlayer(armed, pos);
      return;
    }
    if (swapFrom === null) {
      if (slots[pos]) setSwapFrom(pos);
      return;
    }
    if (swapFrom !== pos) {
      setSlots((prev) => {
        const next = [...prev];
        [next[swapFrom], next[pos]] = [next[pos], next[swapFrom]];
        return next;
      });
    }
    setSwapFrom(null);
  }

  const token = courtSize ? Math.max(40, Math.min(56, Math.round(courtSize.w * 0.15))) : 48;
  const draggedBench = drag ? bench.find((p) => p.user_id === drag.id) : null;
  const hint = armed
    ? "Toca na posição (1–5) do jogador que vai sair"
    : swapFrom !== null
      ? "Toca noutra posição para trocar os dois jogadores de posição"
      : "Arrasta um suplente para uma posição, ou toca nele e depois na posição. Toca num jogador em campo para trocar de posição";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Substituições"
      style={{
        position: "fixed", inset: 0, zIndex: 300, display: "flex", flexDirection: "column",
        background: "rgba(0,0,0,0.6)", fontFamily: SANS, touchAction: "none",
      }}
      onClick={(e) => { if (e.target === e.currentTarget && !recording) onClose(); }}
    >
      <div style={{
        margin: "auto", width: "min(880px, 96vw)", height: "min(700px, 94vh)",
        background: "var(--panel)", color: "var(--text)", border: "1px solid var(--line)",
        borderRadius: 18, display: "flex", flexDirection: "column", overflow: "hidden",
      }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderBottom: "1px solid var(--line)", flexShrink: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 800 }}>Substituições</span>
          <span style={{ fontSize: 11, color: "var(--muted)", flex: 1 }}>{hint}</span>
          <button onClick={onClose} aria-label="Fechar" style={{
            width: 32, height: 32, borderRadius: 8, border: "1px solid var(--line)",
            background: "var(--chip)", color: "var(--text)", cursor: "pointer", fontSize: 14,
          }}>✕</button>
        </div>

        {/* Body: court + bench (side by side on wide screens, stacked on narrow ones) */}
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: wide ? "row" : "column" }}>

        {/* Half court */}
        <div ref={areaRef} style={{
          flex: wide ? "1 1 0" : "0 0 46%", minHeight: 0, minWidth: 0, margin: 12,
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          {courtSize && (
            <div style={{
              position: "relative", width: courtSize.w, height: courtSize.h, flexShrink: 0,
              borderRadius: 12, overflow: "hidden", background: "var(--accentSoft)", border: "2px solid var(--accent)",
            }}>
              <svg
                viewBox={`0 0 ${COURT_VIEW_W} ${COURT_VIEW_H}`}
                preserveAspectRatio="none"
                aria-hidden
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", color: "var(--accent)" }}
              >
                <CourtLines lineOpacity={0.55} />
              </svg>

              {POSITIONS.map((pos, i) => {
                const playerId = slots[i];
                const player = playerId ? playerById.get(playerId) : undefined;
                const stats = player ? derivedStats.get(player.user_id) : undefined;
                const fouls = stats?.fouls_total ?? 0;
                const foulOut = fouls >= 5;
                const isSwapSource = swapFrom === i;
                const target = armed !== null && !!player;
                const dropHover = drag !== null && hoverPos === i;
                const highlight = isSwapSource || target || dropHover;
                return (
                  <div
                    key={pos.n}
                    ref={(el) => { slotRefs.current[i] = el; }}
                    data-position={pos.n}
                    onClick={() => handlePositionTap(i)}
                    style={{
                      position: "absolute", left: `${pos.x}%`, top: `${pos.y}%`, transform: "translate(-50%,-50%)",
                      display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                      minWidth: 64, padding: 4, cursor: armed || player ? "pointer" : "default",
                    }}
                  >
                    <div style={{ position: "relative" }}>
                      <div style={{
                        width: token, height: token, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
                        fontFamily: MONO, fontWeight: 700, fontSize: player ? Math.round(token * 0.32) : 20,
                        transform: dropHover ? "scale(1.18)" : undefined, transition: "transform 80ms",
                        background: player ? "var(--panel)" : "transparent",
                        border: player
                          ? foulOut ? "2px dashed var(--danger)" : highlight ? "2px solid var(--accent)" : "2px solid var(--line)"
                          : "2px dashed var(--accent)",
                        color: player ? (foulOut ? "var(--danger)" : "var(--text)") : "var(--accent)",
                        boxShadow: highlight ? "0 0 0 4px oklch(0.5 0.14 150 / 0.35)" : undefined,
                        opacity: player ? 1 : 0.7,
                      }}>
                        {player ? (player.jersey_number ?? "–") : pos.n}
                      </div>
                      {player && (
                        <span style={{
                          position: "absolute", top: -6, left: -6, width: 20, height: 20, borderRadius: "50%",
                          display: "flex", alignItems: "center", justifyContent: "center",
                          background: "var(--accent)", color: "var(--accentInk)", fontFamily: MONO, fontSize: 11, fontWeight: 800,
                        }}>
                          {pos.n}
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text)", background: "var(--panel)", padding: "1px 6px", borderRadius: 999, whiteSpace: "nowrap" }}>
                      {player ? `${liveName(player.user.name)}${foulOut ? " ⚠ 5F" : ""}` : pos.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bench: large drag cards */}
        <div style={{
          flex: wide ? "0 0 42%" : "1 1 0", minHeight: 0, minWidth: 0, overflowY: "auto",
          padding: 12, display: "flex", flexDirection: "column", gap: 10,
          borderLeft: wide ? "1px solid var(--line)" : undefined,
          borderTop: wide ? undefined : "1px solid var(--line)",
        }}>
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.08em", color: "var(--muted)" }}>
            BANCO · {bench.length}
          </span>
          {BENCH_GROUPS.map((group) => {
            const members = bench
              .filter((p) => benchGroupKey(p) === group.key)
              .sort((x, y) => (x.jersey_number ?? 999) - (y.jersey_number ?? 999));
            if (members.length === 0) return null;
            return (
              <div key={group.key} data-bench-group={group.key} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, borderBottom: "1px solid var(--line)", paddingBottom: 4 }}>
                  <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.08em", color: "var(--text)" }}>{group.label}</span>
                  {group.hint && <span style={{ fontSize: 11, color: "var(--muted)" }}>{group.hint}</span>}
                  <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 12, fontWeight: 700, color: "var(--muted)" }}>{members.length}</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
                  {members.map((player) => {
                    const stats = derivedStats.get(player.user_id);
                    const isArmed = armed === player.user_id;
                    const isDragging = drag?.id === player.user_id;
                    return (
                      <div
                        key={player.user_id}
                        onPointerDown={(e) => handleBenchPointerDown(player.user_id, e)}
                        onPointerMove={handleBenchPointerMove}
                        onPointerUp={handleBenchPointerUp}
                        style={{
                          display: "flex", alignItems: "center", gap: 10, minHeight: 84,
                          padding: "12px 14px", borderRadius: 14, cursor: recording ? "default" : "grab",
                          background: isArmed ? "var(--accentSoft)" : "var(--chip)", color: "var(--text)",
                          border: isArmed ? "2px solid var(--accent)" : "2px solid var(--line)",
                          opacity: isDragging ? 0.4 : 1,
                          touchAction: "none", userSelect: "none",
                        }}
                      >
                        <span style={{ fontFamily: MONO, fontWeight: 800, fontSize: 28, color: "var(--muted)", minWidth: 36, textAlign: "center" }}>
                          {player.jersey_number ?? "–"}
                        </span>
                        <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                          <span style={{ fontSize: 14, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {liveName(player.user.name)}
                          </span>
                          <span style={{ fontSize: 12, color: "var(--muted)" }}>
                            {stats?.pts ?? 0} pts · {formatMinutes(stats?.secs_played)}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {bench.length === 0 && (
            <span style={{ fontSize: 12, color: "var(--muted)" }}>Sem suplentes disponíveis</span>
          )}
        </div>
        </div>
      </div>

      {/* Dragged chip ghost */}
      {drag && draggedBench && (
        <div style={{
          position: "fixed", left: drag.x, top: drag.y, transform: "translate(-50%,-50%)",
          pointerEvents: "none", zIndex: 310,
          display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 999,
          background: "var(--accent)", color: "var(--accentInk)", fontSize: 13, fontWeight: 700,
          boxShadow: "0 4px 16px rgba(0,0,0,0.4)",
        }}>
          #{draggedBench.jersey_number ?? "–"} {liveName(draggedBench.user.name)}
        </div>
      )}
    </div>
  );
}
