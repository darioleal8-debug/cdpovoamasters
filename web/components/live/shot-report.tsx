"use client";

import { useMemo, useState } from "react";
import { ShotChart, ZoneHeatmap } from "@/components/live/shot-court";
import { shotsFromPlays, zoneStats, type ShotPoint } from "@/lib/live/shot-zones";

export interface ShotRow {
  event_type: string;
  shot_x: number | null;
  shot_y: number | null;
  shot_zone: string | null;
  is_home_team?: boolean;
  player_id?: string | null;
  deleted_at?: string | null;
}

interface PlayerOption { id: string; name: string; number?: number | null }

function pct(made: number, att: number) {
  return att > 0 ? `${Math.round((made / att) * 100)}%` : "—";
}

/**
 * Shot chart + zone map. Used in the game report (team or per player) and on the
 * player profile (all official games). Free throws are excluded: they always come from the line.
 */
export function ShotReport({
  plays, players, fixedPlayerId, emptyText, selectedPlayerId, onSelectPlayer,
}: {
  plays: ShotRow[];
  /** When given, shows a player filter ("Todos os jogadores" + each player). */
  players?: PlayerOption[];
  /** Locks the report to a single player (profile page). */
  fixedPlayerId?: string;
  emptyText?: string;
  /** Optional controlled player filter ("all" or a player id), e.g. driven by clicking a player row. */
  selectedPlayerId?: string;
  onSelectPlayer?: (id: string) => void;
}) {
  const [ownPlayerId, setOwnPlayerId] = useState<string>("all");
  const playerId = selectedPlayerId ?? ownPlayerId;
  const setPlayerId = (id: string) => { setOwnPlayerId(id); onSelectPlayer?.(id); };
  const [view, setView] = useState<"chart" | "zones">("chart");

  const [side, setSide] = useState<"home" | "away">("home");
  const hasOpp = !fixedPlayerId && plays.some(
    (p) => p.is_home_team === false && !p.deleted_at && p.shot_x !== null && p.shot_x !== undefined
  );
  const away = hasOpp && side === "away";

  const activePlayer = away ? undefined : fixedPlayerId ?? (playerId === "all" ? undefined : playerId);

  const shots: ShotPoint[] = useMemo(
    () => shotsFromPlays(plays, { playerId: activePlayer, side: away ? "away" : "home" }),
    [plays, activePlayer, away]
  );
  const ft = useMemo(() => {
    const all = shotsFromPlays(plays, { playerId: activePlayer, includeFreeThrows: true, side: away ? "away" : "home" })
      .filter((s) => s.kind === "ft");
    return { made: all.filter((s) => s.made).length, att: all.length };
  }, [plays, activePlayer, away]);
  const zones = useMemo(() => zoneStats(shots), [shots]);

  const made = shots.filter((s) => s.made).length;
  const m2 = shots.filter((s) => s.kind === "2" && s.made).length;
  const a2 = shots.filter((s) => s.kind === "2").length;
  const m3 = shots.filter((s) => s.kind === "3" && s.made).length;
  const a3 = shots.filter((s) => s.kind === "3").length;

  const tab = (on: boolean): React.CSSProperties => ({
    height: 34, padding: "0 14px", borderRadius: 999, cursor: "pointer", fontSize: 13, fontWeight: 700,
    border: "1px solid var(--border, #d4d4d8)",
    background: on ? "var(--club-primary, #111)" : "transparent",
    color: on ? "var(--club-primary-fg, #fff)" : "inherit",
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button style={tab(view === "chart")} onClick={() => setView("chart")}>Shot chart</button>
        <button style={tab(view === "zones")} onClick={() => setView("zones")}>Zones</button>
        {hasOpp && (
          <>
            <button style={tab(!away)} onClick={() => setSide("home")}>A nossa equipa</button>
            <button style={tab(away)} onClick={() => setSide("away")}>Adversário</button>
          </>
        )}
        {players && !fixedPlayerId && !away && (
          <select
            value={playerId}
            onChange={(e) => setPlayerId(e.target.value)}
            aria-label="Player"
            style={{ height: 34, borderRadius: 8, padding: "0 10px", fontSize: 13, border: "1px solid var(--border, #d4d4d8)", background: "transparent", marginLeft: "auto" }}
          >
            <option value="all">Todos os jogadores</option>
            {players.map((p) => (
              <option key={p.id} value={p.id}>{p.number != null ? `#${p.number} ` : ""}{p.name}</option>
            ))}
          </select>
        )}
      </div>

      {shots.length === 0 ? (
        <p style={{ margin: 0, fontSize: 14, opacity: 0.7 }}>
          {emptyText ?? "Ainda não há locais de lançamento registados."}
        </p>
      ) : (
        <>
          <div style={{ maxWidth: 520, width: "100%" }}>
            {view === "zones" ? <ZoneHeatmap stats={zones} /> : <ShotChart shots={shots} />}
          </div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13 }}>
            <span><strong>FG</strong> {made}/{shots.length} ({pct(made, shots.length)})</span>
            <span><strong>2PT</strong> {m2}/{a2} ({pct(m2, a2)})</span>
            <span><strong>3PT</strong> {m3}/{a3} ({pct(m3, a3)})</span>
            {ft.att > 0 && <span><strong>FT</strong> {ft.made}/{ft.att} ({pct(ft.made, ft.att)})</span>}
            {view === "chart" ? (
              <span style={{ opacity: 0.7 }}>
                <span style={{ color: "#22c55e", fontWeight: 800 }}>●</span> convertido ·{" "}
                <span style={{ color: "#ef4444", fontWeight: 800 }}>×</span> falhado
              </span>
            ) : (
              <span style={{ opacity: 0.7 }}>
                Vermelho → verde = FG% mais baixo → mais alto (convertidos/tentados por zona)
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
