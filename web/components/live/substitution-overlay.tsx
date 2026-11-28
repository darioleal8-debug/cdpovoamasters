"use client";

import { useEffect, useRef, useState } from "react";
import type { PlayerWithUser } from "@/types/database";
import type { DerivedPlayerStats } from "@/lib/live/derive-stats";
import { formatMinutes } from "@/lib/live/minutes";
import { liveName } from "@/lib/live/player-name";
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

// Fixed, schematic on-court slots — not meant to reflect real tactical positions,
// just five evenly spread anchor points on the court graphic.
const SLOTS = [
  { left: "16%", top: "26%" },
  { left: "38%", top: "10%" },
  { left: "62%", top: "10%" },
  { left: "84%", top: "26%", translateX: true },
  { left: "50%", top: "58%", translateX: true },
];

const DRAG_THRESHOLD = 10;

/**
 * Full-screen substitution screen: drag a bench chip onto an on-court token to swap them,
 * or tap a bench chip to arm it and then tap the on-court token — either path calls the
 * same onSubstitute. Tap stays available because real drag-and-drop on a tablet, in a noisy
 * gym with a stressed scorer, is less reliable than two deliberate taps.
 */
export function SubstitutionOverlay({ onCourt, bench, derivedStats, recording, onSubstitute, onSetLineup, onClose }: Props) {
  const [armed, setArmed] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const dragCandidate = useRef<{ id: string; startX: number; startY: number; dragging: boolean } | null>(null);
  const courtRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  function hitCourtId(clientX: number, clientY: number): string | null {
    for (const [id, el] of courtRefs.current) {
      const r = el.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) return id;
    }
    return null;
  }

  function finishSub(inId: string, outId: string) {
    if (recording) return;
    onSubstitute(inId, outId);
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
    if (cand.dragging) setDrag({ id: cand.id, x: e.clientX, y: e.clientY });
  }

  function handleBenchPointerUp(e: React.PointerEvent) {
    const cand = dragCandidate.current;
    dragCandidate.current = null;
    if (!cand) return;
    if (cand.dragging) {
      setDrag(null);
      const targetId = hitCourtId(e.clientX, e.clientY);
      if (targetId) finishSub(cand.id, targetId);
    } else {
      // Plain tap: arm this bench player, or add directly if a slot is open.
      if (onCourt.length < 5) {
        onSetLineup([...onCourt.map((p) => p.user_id), cand.id]);
      } else {
        setArmed((prev) => (prev === cand.id ? null : cand.id));
      }
    }
  }

  function handleCourtTap(outId: string) {
    if (armed) finishSub(armed, outId);
  }

  const draggedBench = drag ? bench.find((p) => p.user_id === drag.id) : null;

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
        margin: "auto", width: "min(880px, 96vw)", height: "min(640px, 92vh)",
        background: "var(--panel)", color: "var(--text)", border: "1px solid var(--line)",
        borderRadius: 18, display: "flex", flexDirection: "column", overflow: "hidden",
      }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderBottom: "1px solid var(--line)", flexShrink: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 800 }}>Substituições</span>
          <span style={{ fontSize: 11, color: "var(--muted)", flex: 1 }}>
            {armed ? "Toca no jogador em campo que vai sair" : "Arrasta um suplente para o campo, ou toca nele e depois no jogador que sai"}
          </span>
          <button onClick={onClose} style={{
            width: 32, height: 32, borderRadius: 8, border: "1px solid var(--line)",
            background: "var(--chip)", color: "var(--text)", cursor: "pointer", fontSize: 14,
          }}>✕</button>
        </div>

        {/* Court */}
        <div style={{ flex: 1, minHeight: 0, position: "relative", margin: 12, borderRadius: 14, background: "var(--accentSoft)", border: "2px solid var(--accent)" }}>
          <div style={{ position: "absolute", inset: 10, border: "2px solid var(--accent)", borderRadius: 10, opacity: 0.5 }} />
          <div style={{
            position: "absolute", left: "50%", top: "50%", width: "22%", aspectRatio: "1", minWidth: 60,
            border: "2px solid var(--accent)", borderRadius: "50%", opacity: 0.5, transform: "translate(-50%,-50%)",
          }} />
          {onCourt.map((player, i) => {
            const stats = derivedStats.get(player.user_id);
            const fouls = stats?.fouls_total ?? 0;
            const foulOut = fouls >= 5;
            const slot = SLOTS[i] ?? SLOTS[SLOTS.length - 1];
            return (
              <div
                key={player.user_id}
                data-court-id={player.user_id}
                ref={(el) => { if (el) courtRefs.current.set(player.user_id, el); else courtRefs.current.delete(player.user_id); }}
                onClick={() => handleCourtTap(player.user_id)}
                style={{
                  position: "absolute", left: slot.left, top: slot.top,
                  transform: slot.translateX ? "translate(-100%,0)" : undefined,
                  display: "flex", flexDirection: "column", alignItems: "center", gap: 4, cursor: armed ? "pointer" : "default",
                }}
              >
                <div style={{
                  width: 56, height: 56, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
                  fontFamily: MONO, fontWeight: 700, fontSize: 18,
                  background: "var(--panel)",
                  border: foulOut ? "2px dashed var(--danger)" : armed ? "2px solid var(--accent)" : "2px solid var(--line)",
                  color: foulOut ? "var(--danger)" : "var(--text)",
                  boxShadow: armed ? "0 0 0 3px oklch(0.5 0.14 150 / 0.2)" : undefined,
                }}>
                  {player.jersey_number ?? "–"}
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text)", background: "var(--panel)", padding: "1px 6px", borderRadius: 999, whiteSpace: "nowrap" }}>
                  {liveName(player.user.name)}{foulOut ? " ⚠ 5F" : ""}
                </span>
              </div>
            );
          })}
        </div>

        {/* Bench strip */}
        <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "10px 16px", borderTop: "1px solid var(--line)", flexShrink: 0 }}>
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.08em", color: "var(--muted)", alignSelf: "center", whiteSpace: "nowrap" }}>
            BANCO
          </span>
          {bench.map((player) => {
            const stats = derivedStats.get(player.user_id);
            const isArmed = armed === player.user_id;
            return (
              <div
                key={player.user_id}
                onPointerDown={(e) => handleBenchPointerDown(player.user_id, e)}
                onPointerMove={handleBenchPointerMove}
                onPointerUp={handleBenchPointerUp}
                style={{
                  flexShrink: 0, display: "flex", alignItems: "center", gap: 6,
                  padding: "8px 14px", borderRadius: 999, cursor: recording ? "default" : "grab",
                  background: "var(--chip)", color: "var(--text)", fontSize: 13, fontWeight: 600,
                  border: isArmed ? "2px solid var(--accent)" : "1px solid var(--line)",
                  touchAction: "none", userSelect: "none",
                }}
              >
                <span style={{ fontFamily: MONO, color: "var(--muted)" }}>#{player.jersey_number ?? "–"}</span>
                {liveName(player.user.name)} · {stats?.pts ?? 0} pts · {formatMinutes(stats?.secs_played)}
              </div>
            );
          })}
          {bench.length === 0 && (
            <span style={{ fontSize: 12, color: "var(--muted)" }}>Sem suplentes disponíveis</span>
          )}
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
