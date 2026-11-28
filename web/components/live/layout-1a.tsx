"use client";

import { useState } from "react";
import { formatMinutes } from "@/lib/live/minutes";
import type { GameSession, PlayByPlay, PlayEventType } from "@/types/database";
import type { PlayerWithUser } from "@/types/database";
import type { DerivedPlayerStats } from "@/lib/live/derive-stats";
import { deriveTimeouts, BONUS_THRESHOLD, FOUL_OUT_LIMIT } from "@/lib/live/derive-stats";
import { formatClock } from "@/hooks/use-live-game";
import { MONO, SANS } from "./tokens";
import { PeriodBar } from "@/components/live/period-bar";
import { liveName } from "@/lib/live/player-name";
import { clockButtonColors } from "@/lib/live/clock-button";

// ── Types ────────────────────────────────────────────────────────────────────

type FoulType = "foul_def" | "foul_of" | "foul_tec" | "foul_anti";

export interface Layout1aProps {
  session: GameSession;
  roster: PlayerWithUser[];
  onCourt: PlayerWithUser[];
  bench: PlayerWithUser[];
  plays: PlayByPlay[];
  derivedStats: Map<string, DerivedPlayerStats>;
  clockSecs: number;
  recording: boolean;
  homeFouls: number;
  awayFouls: number;
  awayRebOff: number;
  awayRebDef: number;
  onRecordPlay: (eventType: PlayEventType, playerId: string) => Promise<boolean>;
  onRecordOpponentPoints: (pts: 1 | 2 | 3) => Promise<void>;
  onRecordOpponentMiss: (pts: 1 | 2 | 3) => Promise<void>;
  onRecordOpponentFoul: (type: FoulType) => Promise<void>;
  onRecordOpponentReb: (type: "reb_off" | "reb_def") => Promise<void>;
  onRecordOpponentTurnover: () => Promise<void>;
  onStartClock: () => Promise<void>;
  onStopClock: () => Promise<void>;
  onNextPeriod: () => void;
  onFinish: () => void;
  onSubstitute: (inId: string, outId: string) => Promise<void>;
  onSetLineup: (ids: string[]) => Promise<boolean>;
  onUndoPlay: (id: string) => Promise<boolean>;
  onTimeout?: (team: "home" | "away") => Promise<void>;
  /** Name of the club using the scorer (never hard-coded). */
  clubName?: string;
}

// ── Event labels ──────────────────────────────────────────────────────────────

export const EVENT_LABELS: Record<string, string> = {
  "2pt_made": "2PT made",             "2pt_miss": "2PT missed",
  "3pt_made": "3PT made",             "3pt_miss": "3PT missed",
  "ft_made": "Free throw made",    "ft_miss": "Free throw missed",
  "rebound_off": "Offensive rebound", "rebound_def": "Defensive rebound",
  "assist": "Assist",                 "steal": "Steal",
  "block": "Block",                  "turnover": "Turnover",
  "foul_committed": "Foul",           "foul_drawn": "Foul drawn",
  "foul_def": "Defensive foul",    "foul_of": "Offensive foul",
  "foul_tec": "Technical foul",    "foul_anti": "Unsportsmanlike foul",
  "substitution_in": "Subbed in",      "substitution_out": "Subbed out",
  "timeout": "Timeout",               "period_end": "End of period",
  "game_start": "Game start",        "game_end": "Game end",
};

// ── Action definitions ────────────────────────────────────────────────────────

interface ActionDef { event: PlayEventType; label: string; sub: string; style: "accent" | "neutral" | "danger"; }

const ACTIONS: ActionDef[] = [
  { event: "2pt_made",    label: "+2",           sub: "MADE",         style: "accent"  },
  { event: "3pt_made",    label: "+3",           sub: "MADE",         style: "accent"  },
  { event: "ft_made",     label: "+1",           sub: "FREE THROW",        style: "accent"  },
  { event: "ft_miss",     label: "×1P",          sub: "FT MISSED",style: "neutral" },
  { event: "2pt_miss",    label: "×2P",          sub: "MISSED",            style: "neutral" },
  { event: "3pt_miss",    label: "×3P",          sub: "MISSED",            style: "neutral" },
  { event: "rebound_off", label: "OFF. REB",      sub: "",                   style: "neutral" },
  { event: "rebound_def", label: "DEF. REB",     sub: "",                   style: "neutral" },
  { event: "steal",       label: "STEAL",        sub: "",                   style: "neutral" },
  { event: "turnover",    label: "TURNOVER",sub: "",                   style: "neutral" },
  { event: "block",       label: "BLOCK",        sub: "",                   style: "neutral" },
  { event: "foul_def",    label: "DEF.",      sub: "FOUL",              style: "danger"  },
  { event: "foul_of",     label: "OFF.",       sub: "FOUL",              style: "danger"  },
  { event: "foul_tec",    label: "TECHNICAL",      sub: "FOUL",              style: "danger"  },
  { event: "foul_anti",   label: "UNSPORTS.",    sub: "FOUL",              style: "danger"  },
  { event: "foul_drawn",  label: "DRAWN",   sub: "FOUL",              style: "neutral" },
];

// ── Sub-components ────────────────────────────────────────────────────────────

function Pips({ count, max = 5 }: { count: number; max?: number }) {
  return (
    <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
      {Array.from({ length: max }).map((_, i) => (
        <span key={i} style={{
          width: 30, height: 12, borderRadius: 6, display: "inline-block",
          background: i < count
            ? (count >= 4 ? "var(--danger)" : "var(--accent)")
            : "var(--dim)",
        }} />
      ))}
    </div>
  );
}

function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
      <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>
        {children}
      </span>
      {right && <span style={{ fontSize: 11, color: "var(--muted)", fontFamily: SANS }}>{right}</span>}
    </div>
  );
}

function Panel({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{
      background: "var(--panel)", border: "1px solid var(--line)",
      borderRadius: 16, padding: "12px 18px", ...style,
    }}>
      {children}
    </div>
  );
}

// ── Scoreboard (1a variant — two panels) ──────────────────────────────────────

function Scoreboard1a({
  session, clockSecs, homeFouls, awayFouls, awayRebOff, awayRebDef,
  homeTimeouts, awayTimeouts, timeoutsMax, timeoutsLabel,
  onStartClock, onStopClock, onNextPeriod, onFinish, onTimeout, clubName,
}: {
  session: GameSession; clockSecs: number; homeFouls: number; awayFouls: number;
  awayRebOff: number; awayRebDef: number;
  homeTimeouts: number; awayTimeouts: number; timeoutsMax: number; timeoutsLabel: string;
  onStartClock: () => void; onStopClock: () => void; onNextPeriod: () => void; onFinish: () => void;
  onTimeout?: (team: "home" | "away") => void; clubName?: string;
}) {
  const running = session.clock_running;

  function handleTimeout(team: "home" | "away") {
    if (!onTimeout) return;
    const used = team === "home" ? homeTimeouts : awayTimeouts;
    if (used >= timeoutsMax) {
      const who = team === "home" ? (clubName ?? "This team") : "The opponent";
      const ok = window.confirm(`${who} has already used all ${timeoutsMax} timeouts for the ${timeoutsLabel}. Record another one anyway?`);
      if (!ok) return;
    }
    onTimeout(team);
  }
  return (
    <div style={{ display: "flex", gap: 14 }}>
      {/* Score panel */}
      <Panel style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 24 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>
              {clubName ?? "HOME"}
            </span>
            <span style={{ fontFamily: MONO, fontSize: 48, fontWeight: 700, lineHeight: 1, color: "var(--text)" }}>
              {session.home_score}
            </span>
          </div>
          <span style={{ fontFamily: MONO, fontSize: 28, fontWeight: 700, color: "var(--muted)", paddingBottom: 6 }}>:</span>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>
              PTS (OPP.)
            </span>
            <span style={{ fontFamily: MONO, fontSize: 48, fontWeight: 700, lineHeight: 1, color: "var(--text)" }}>
              {session.away_score}
            </span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2, paddingBottom: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.08em", color: "var(--muted)", fontFamily: SANS }}>
              OPP. REBOUNDS {awayRebOff + awayRebDef}
            </span>
            <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.08em", color: awayFouls >= 4 ? "var(--danger)" : "var(--muted)", fontFamily: SANS }}>
              FOULS {awayFouls}/5
              {awayFouls >= BONUS_THRESHOLD && (
                <span style={{ marginLeft: 6, padding: "1px 6px", borderRadius: 999, background: "var(--danger)", color: "white", fontSize: 9, letterSpacing: "0.06em" }}>
                  BONUS
                </span>
              )}
            </span>
          </div>
        </div>
      </Panel>

      {/* Clock panel */}
      <Panel style={{ minWidth: 320, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>
            PERIOD {session.current_period}
          </span>
          <span style={{
            fontSize: 10, fontWeight: 800, borderRadius: 999, padding: "2px 8px",
            background: "var(--accentSoft)", color: "var(--accent)", letterSpacing: "0.08em",
            fontFamily: SANS,
          }}>
            ● LIVE
          </span>
        </div>
        <span style={{ fontFamily: MONO, fontSize: 40, fontWeight: 700, lineHeight: 1, color: "var(--text)" }}>
          {formatClock(clockSecs)}
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={running ? onStopClock : onStartClock}
            style={{
              flex: 1, height: 64, minWidth: 140, borderRadius: 12, border: "none", cursor: "pointer",
              fontFamily: SANS, fontSize: 22, fontWeight: 800,
              ...clockButtonColors(running),
            }}
          >
            {running ? "■ Stop" : "▶ Start"}
          </button>
          <PeriodBar period={session.current_period} homeScore={session.home_score} awayScore={session.away_score}
            onNextPeriod={onNextPeriod} onFinish={onFinish} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: homeFouls >= 4 ? "var(--danger)" : "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>
            TEAM FOULS {homeFouls}/5
            {homeFouls >= BONUS_THRESHOLD && (
              <span style={{ marginLeft: 6, padding: "1px 6px", borderRadius: 999, background: "var(--danger)", color: "white", fontSize: 9, letterSpacing: "0.06em" }}>
                BONUS
              </span>
            )}
          </span>
          <Pips count={homeFouls} />
        </div>
        {onTimeout && (
          <div style={{ display: "flex", gap: 8 }}>
            {(["home", "away"] as const).map((team) => {
              const used = team === "home" ? homeTimeouts : awayTimeouts;
              const exhausted = used >= timeoutsMax;
              return (
                <button
                  key={team}
                  onClick={() => handleTimeout(team)}
                  title={`${used}/${timeoutsMax} used (${timeoutsLabel})`}
                  style={{
                    flex: 1, height: 38, borderRadius: 10, cursor: "pointer",
                    fontFamily: SANS, fontSize: 12, fontWeight: 700,
                    background: exhausted ? "var(--dangerSoft)" : "var(--chip)",
                    border: `1px solid ${exhausted ? "var(--danger)" : "var(--line)"}`,
                    color: exhausted ? "var(--danger)" : "var(--text)",
                  }}
                >
                  Timeout {team === "home" ? "us" : "opp."} ({used}/{timeoutsMax})
                </button>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}

// ── Opponent bar ───────────────────────────────────────────────────────────────

function OpponentBar({
  session, awayFouls, awayRebOff, awayRebDef, awayTurnovers, recording,
  onRecordOpponentPoints, onRecordOpponentMiss, onRecordOpponentFoul, onRecordOpponentReb, onRecordOpponentTurnover,
}: {
  session: GameSession; awayFouls: number; awayRebOff: number; awayRebDef: number; awayTurnovers: number; recording: boolean;
  onRecordOpponentPoints: (pts: 1|2|3) => void;
  onRecordOpponentMiss: (pts: 1|2|3) => void;
  onRecordOpponentFoul: (type: FoulType) => void;
  onRecordOpponentReb: (type: "reb_off"|"reb_def") => void;
  onRecordOpponentTurnover: () => void;
}) {
  const btnBase: React.CSSProperties = {
    fontFamily: SANS, fontWeight: 800, fontSize: 13, height: 46, borderRadius: 10,
    border: "1px solid var(--line)", cursor: "pointer", transition: "opacity 0.1s",
    background: "var(--chip)", color: "var(--text)",
  };
  const dangerBtn: React.CSSProperties = {
    ...btnBase,
    background: "var(--dangerSoft)", color: "var(--danger)", borderColor: "var(--danger)",
  };
  const accentBtn: React.CSSProperties = {
    ...btnBase, minWidth: 56,
    background: "var(--chip)", color: "var(--text)",
  };

  return (
    <Panel>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 16 }}>
        {/* Title */}
        <div style={{ minWidth: 160 }}>
          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.08em", color: "var(--text)", fontFamily: SANS }}>
            OPPONENT · PTS
          </div>
          <div style={{ fontSize: 11, color: "var(--muted)", fontFamily: SANS, marginTop: 2 }}>
            {session.away_score} in game · no individual tracking
          </div>
        </div>

        {/* Points */}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>POINTS</span>
          <div style={{ display: "flex", gap: 6 }}>
            {([1, 2, 3] as const).map(pts => (
              <button key={pts} onClick={() => onRecordOpponentPoints(pts)} disabled={recording}
                style={{ ...accentBtn, width: 48 }}>+{pts}</button>
            ))}
            {([1, 2, 3] as const).map(pts => (
              <button key={`miss${pts}`} onClick={() => onRecordOpponentMiss(pts)} disabled={recording}
                title={`Opponent missed ${pts === 1 ? "free throw" : `${pts}PT`}`}
                style={{ ...btnBase, width: 48, border: "1px solid var(--danger, #dc2626)", background: "var(--dangerSoft, transparent)", color: "var(--danger, #dc2626)" }}>✕{pts}</button>
            ))}
          </div>
        </div>

        {/* Rebounds */}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>REBOUNDS</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => onRecordOpponentReb("reb_off")} disabled={recording}
              style={{ ...btnBase, padding: "0 12px" }}>OFF. REB</button>
            <button onClick={() => onRecordOpponentReb("reb_def")} disabled={recording}
              style={{ ...btnBase, padding: "0 12px" }}>DEF. REB</button>
          </div>
        </div>

        {/* Turnovers */}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>TURNOVERS</span>
          <button onClick={() => onRecordOpponentTurnover()} disabled={recording}
            style={{ ...btnBase, padding: "0 12px" }}>TURNOVER ({awayTurnovers})</button>
        </div>

        {/* Opponent fouls */}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>OPPONENT FOULS</span>
          <div style={{ display: "flex", gap: 6 }}>
            {(["foul_def","foul_of","foul_tec","foul_anti"] as FoulType[]).map((t, i) => (
              <button key={t} onClick={() => onRecordOpponentFoul(t)} disabled={recording}
                style={{ ...dangerBtn, padding: "0 12px" }}>
                {["DEFENSIVE","OFFENSIVE","TECHNICAL","UNSPORTS."][i]}
              </button>
            ))}
          </div>
        </div>

        <div style={{ flex: 1 }} />

        {/* Pips */}
        <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: awayFouls >= 4 ? "var(--danger)" : "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>
            TEAM FOULS {awayFouls}/5
            {awayFouls >= BONUS_THRESHOLD && (
              <span style={{ marginLeft: 6, padding: "1px 6px", borderRadius: 999, background: "var(--danger)", color: "white", fontSize: 9, letterSpacing: "0.06em" }}>
                BONUS
              </span>
            )}
          </span>
          <Pips count={awayFouls} />
        </div>
      </div>
    </Panel>
  );
}

// ── Action Panel ───────────────────────────────────────────────────────────────

function ActionPanel({
  player, recording,
  onAction,
}: {
  player: PlayerWithUser | null;
  recording: boolean;
  onAction: (event: PlayEventType) => void;
}) {
  const btnStyle = (style: "accent" | "neutral" | "danger"): React.CSSProperties => ({
    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
    gap: 2, height: 56, borderRadius: 10, border: "1px solid",
    cursor: player ? "pointer" : "default", fontFamily: SANS,
    opacity: player ? 1 : 0.35, transition: "opacity 0.1s",
    ...(style === "accent" ? {
      background: "var(--accentSoft)", borderColor: "var(--accent)", color: "var(--accent)",
    } : style === "danger" ? {
      background: "var(--dangerSoft)", borderColor: "var(--danger)", color: "var(--danger)",
    } : {
      background: "var(--chip)", borderColor: "var(--line)", color: "var(--text)",
    }),
  });

  return (
    <div style={{
      width: 330, flexShrink: 0,
      background: "var(--panel)", border: "1px solid var(--line)",
      borderRadius: 16, padding: 14,
      display: "flex", flexDirection: "column", gap: 8,
    }}>
      {/* Header */}
      {player ? (
        <div style={{ fontFamily: SANS, fontSize: 13, fontWeight: 700, color: "var(--text)", marginBottom: 4 }}>
          <span style={{ fontFamily: MONO, color: "var(--muted)" }}>#{player.jersey_number}</span>
          {" "}{player.user.name}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 4 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", fontFamily: SANS }}>
            — No player selected
          </span>
          <span style={{ fontSize: 11, color: "var(--muted)", fontFamily: SANS }}>
            Tap a player on court
          </span>
        </div>
      )}

      {/* 2-column grid of action buttons */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        {ACTIONS.map((a) => (
          <button
            key={a.event}
            disabled={!player || recording}
            onClick={() => player && onAction(a.event)}
            style={btnStyle(a.style)}
          >
            <span style={{ fontSize: 14, fontWeight: 800 }}>{a.label}</span>
            {a.sub && <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.08em", opacity: 0.7 }}>{a.sub}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Play Log ───────────────────────────────────────────────────────────────────

function PlayLog({
  plays, roster, recording, onUndoPlay,
}: {
  plays: PlayByPlay[];
  roster: PlayerWithUser[];
  recording: boolean;
  onUndoPlay: (id: string) => void;
}) {
  const visible = plays.slice(0, 4);
  const UNUNDOABLE: string[] = []; // every action can be undone

  return (
    <div style={{
      background: "var(--panel)", border: "1px solid var(--line)",
      borderRadius: 16, padding: "10px 18px",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>
          LOGGED · {plays.length} plays
        </span>
        <span style={{ fontSize: 11, color: "var(--muted)", fontFamily: SANS }}>
          Tap × to undo any play
        </span>
      </div>
      {visible.length === 0 && (
        <span style={{ fontSize: 12, color: "var(--muted)", fontFamily: SANS }}>No plays yet</span>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {visible.map((p) => {
          const player = roster.find((r) => r.user_id === p.player_id);
          const label = EVENT_LABELS[p.event_type] ?? p.event_type;
          const undoable = !UNUNDOABLE.includes(p.event_type);
          return (
            <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontFamily: MONO, fontSize: 12, color: "var(--muted)", minWidth: 50 }}>
                {p.game_clock || "—"}
              </span>
              <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", flex: 1, fontFamily: SANS }}>
                {!p.is_home_team && <span style={{ color: "var(--muted)" }}>Opponent · </span>}
                {player && <span>#{player.jersey_number} {liveName(player.user.name)} · </span>}
                {label}
              </span>
              <span style={{ fontFamily: MONO, fontSize: 11, color: "var(--muted)", minWidth: 60, textAlign: "right" }}>
                {p.home_score_after}–{p.away_score_after}
              </span>
              {undoable ? (
                <button
                  disabled={recording}
                  onClick={() => onUndoPlay(String(p.id))}
                  style={{
                    width: 34, height: 34, borderRadius: 9,
                    border: "1px solid var(--danger)", background: "var(--dangerSoft)",
                    color: "var(--danger)", cursor: "pointer", fontSize: 16, fontWeight: 700,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  ×
                </button>
              ) : (
                <span style={{ width: 34, flexShrink: 0 }} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Main Layout 1a ────────────────────────────────────────────────────────────

export function Layout1a({
  session, roster, onCourt, bench, plays, derivedStats, clockSecs, recording,
  homeFouls, awayFouls, awayRebOff, awayRebDef,
  onRecordPlay, onRecordOpponentPoints, onRecordOpponentMiss, onRecordOpponentFoul, onRecordOpponentReb, onRecordOpponentTurnover,
  onStartClock, onStopClock, onNextPeriod, onFinish, onSubstitute, onSetLineup, onUndoPlay, onTimeout, clubName,
}: Layout1aProps) {
  const [selectedPlayer, setSelectedPlayer] = useState<PlayerWithUser | null>(null);
  const [pendingIn, setPendingIn] = useState<string | null>(null);
  const awayTurnovers = plays.filter((p) => !p.is_home_team && p.event_type === "turnover" && !(p as { deleted_at?: string | null }).deleted_at).length;
  const { home: homeTimeouts, away: awayTimeouts, max: timeoutsMax, label: timeoutsLabel } = deriveTimeouts(plays, session.current_period);

  function getStats(pid: string) { return derivedStats.get(pid); }

  async function handleCourtTap(player: PlayerWithUser) {
    if (pendingIn) {
      // Execute substitution: pendingIn comes in, this player goes out
      await onSubstitute(pendingIn, player.user_id);
      setPendingIn(null);
      setSelectedPlayer(null);
    } else {
      setSelectedPlayer((prev) => prev?.user_id === player.user_id ? null : player);
    }
  }

  async function handleBenchTap(player: PlayerWithUser) {
    if (onCourt.length < 5) {
      // Direct entry: add to lineup
      await onSetLineup([...onCourt.map((p) => p.user_id), player.user_id]);
    } else {
      setPendingIn((prev) => prev === player.user_id ? null : player.user_id);
    }
    setSelectedPlayer(null);
  }

  async function handleAction(event: PlayEventType) {
    if (!selectedPlayer) return;
    const ok = await onRecordPlay(event, selectedPlayer.user_id);
    // keep the player selected if the tap was not accepted (e.g. previous action still saving)
    if (ok) setSelectedPlayer(null);
  }

  const playerCardStyle = (p: PlayerWithUser): React.CSSProperties => {
    const isSelected = selectedPlayer?.user_id === p.user_id;
    const isSubTarget = !!pendingIn && onCourt.some((c) => c.user_id === p.user_id);
    return {
      display: "flex", flexDirection: "column", gap: 8,
      padding: "12px 14px", borderRadius: 14, minHeight: 104, width: "100%",
      textAlign: "left", cursor: "pointer", transition: "all 0.12s",
      background: isSelected ? "var(--accentSoft)" : "var(--panel)",
      border: isSelected
        ? "2px solid var(--accent)"
        : isSubTarget
        ? "2px dashed var(--accent)"
        : "2px solid var(--line)",
      boxShadow: isSelected ? "0 0 0 3px oklch(0.5 0.14 150 / 0.2)" : undefined,
    };
  };

  return (
    <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 14, fontFamily: SANS }}>

      {/* Scoreboard */}
      <Scoreboard1a
        session={session} clockSecs={clockSecs} homeFouls={homeFouls}
        awayFouls={awayFouls} awayRebOff={awayRebOff} awayRebDef={awayRebDef}
        homeTimeouts={homeTimeouts} awayTimeouts={awayTimeouts} timeoutsMax={timeoutsMax} timeoutsLabel={timeoutsLabel}
        onStartClock={onStartClock} onStopClock={onStopClock} onNextPeriod={onNextPeriod} onFinish={onFinish}
        onTimeout={onTimeout} clubName={clubName}
      />

      {/* Opponent bar */}
      <OpponentBar
        session={session} awayFouls={awayFouls} awayRebOff={awayRebOff} awayRebDef={awayRebDef} awayTurnovers={awayTurnovers}
        recording={recording}
        onRecordOpponentPoints={onRecordOpponentPoints}
        onRecordOpponentMiss={onRecordOpponentMiss}
        onRecordOpponentFoul={onRecordOpponentFoul}
        onRecordOpponentReb={onRecordOpponentReb}
        onRecordOpponentTurnover={onRecordOpponentTurnover}
      />

      {/* EM CAMPO section */}
      <div>
        <SectionLabel
          right={pendingIn
            ? "Tap a player on court to substitute"
            : "1 · tap the player → 2 · tap the action"}
        >
          ON COURT · {onCourt.length}/5
        </SectionLabel>

        <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
          {/* Player cards + bench */}
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Court players grid */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {onCourt.map((player) => {
                const stats = getStats(player.user_id);
                const fouls = stats?.fouls_total ?? 0;
                const pts = stats?.pts ?? 0;
                const reb = (stats?.reb_off ?? 0) + (stats?.reb_def ?? 0);
                const ast = stats?.ast ?? 0;
                return (
                  <button key={player.user_id} onClick={() => handleCourtTap(player)}
                    style={playerCardStyle(player)}>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                      <span style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: "var(--muted)" }}>
                        #{player.jersey_number ?? "–"}
                      </span>
                      <span style={{ fontSize: 15, fontWeight: 700, color: "var(--text)" }}>
                        {player.user.name}
                      </span>
                      {fouls >= FOUL_OUT_LIMIT && (
                        <span style={{
                          marginLeft: "auto", padding: "2px 8px", borderRadius: 999,
                          background: "var(--danger)", color: "white", fontSize: 10, fontWeight: 800,
                          letterSpacing: "0.04em", whiteSpace: "nowrap",
                        }}>
                          ⚠ FOULED OUT
                        </span>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 16 }}>
                      {[["MIN", formatMinutes(stats?.secs_played)], ["PTS", pts], ["REB", reb], ["AST", ast], ["PF", fouls]].map(([lbl, val]) => (
                        <div key={lbl as string} style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)" }}>{lbl}</span>
                          <span style={{ fontFamily: MONO, fontSize: 16, fontWeight: 700, color: "var(--text)" }}>{val}</span>
                        </div>
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: 4 }}>
                      {[1,2,3,4,5].map((i) => (
                        <span key={i} style={{
                          width: 8, height: 8, borderRadius: "50%", display: "inline-block",
                          background: i <= fouls
                            ? (fouls >= 4 ? "var(--danger)" : "var(--accent)")
                            : "var(--dim)",
                        }} />
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Bench */}
            {bench.length > 0 && (
              <div>
                <SectionLabel right="Tap a bench player to bring them in">
                  BENCH · SUBSTITUTIONS
                </SectionLabel>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {bench.map((player) => {
                    const stats = getStats(player.user_id);
                    const isPendingIn = pendingIn === player.user_id;
                    return (
                      <button
                        key={player.user_id}
                        onClick={() => handleBenchTap(player)}
                        style={{
                          fontFamily: SANS, fontSize: 13, fontWeight: 600,
                          padding: "8px 16px", borderRadius: 999, cursor: "pointer",
                          background: "var(--chip)", color: "var(--text)",
                          border: isPendingIn
                            ? "2px solid var(--accent)"
                            : "1px solid var(--line)",
                          transition: "all 0.1s",
                        }}
                      >
                        #{player.jersey_number} {liveName(player.user.name)}{" "}
                        {stats?.pts ?? 0} pts · {stats?.fouls_total ?? 0} F · {formatMinutes(stats?.secs_played)} ↑
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Action panel */}
          <ActionPanel
            player={selectedPlayer}
            recording={recording}
            onAction={handleAction}
          />
        </div>
      </div>

      {/* Play log */}
      <PlayLog plays={plays} roster={roster} recording={recording} onUndoPlay={onUndoPlay} />
    </div>
  );
}
