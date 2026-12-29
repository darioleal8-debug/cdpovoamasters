"use client";

import { useState } from "react";
import { LiveConfirm } from "@/components/live/live-confirm";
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
import { SubstitutionOverlay } from "@/components/live/substitution-overlay";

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
  "foul_committed": "Foul",           "foul_drawn": "Falta sofrida",
  "foul_def": "Falta defensiva",    "foul_of": "Falta ofensiva",
  "foul_tec": "Falta técnica",    "foul_anti": "Falta antidesportiva",
  "substitution_in": "Entrou",      "substitution_out": "Saiu",
  "timeout": "Desconto de tempo",               "period_end": "Fim do período",
  "game_start": "Início do jogo",        "game_end": "Fim do jogo",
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
  { event: "foul_def",    label: "FALTA",      sub: "DEFENSIVA",              style: "danger"  },
  { event: "foul_of",     label: "FALTA",       sub: "OFENSIVA",              style: "danger"  },
  { event: "foul_tec",    label: "FALTA",      sub: "TÉCNICA",              style: "danger"  },
  { event: "foul_anti",   label: "FALTA",    sub: "ANTIDESP.",              style: "danger"  },
  { event: "foul_drawn",  label: "FALTA",   sub: "SOFRIDA",              style: "neutral" },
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
      borderRadius: 16, padding: "10px 16px", ...style,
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
  const [pendingTimeout, setPendingTimeout] = useState<"home" | "away" | null>(null);

  function handleTimeout(team: "home" | "away") {
    if (!onTimeout) return;
    const used = team === "home" ? homeTimeouts : awayTimeouts;
    if (used >= timeoutsMax) { setPendingTimeout(team); return; } // in-screen confirm (visible in full screen)
    onTimeout(team);
  }
  return (
    <div style={{ display: "flex", gap: 14 }}>
      <LiveConfirm
        open={pendingTimeout !== null}
        title="Registar outro desconto de tempo?"
        message={`${pendingTimeout === "home" ? (clubName ?? "Esta equipa") : "O adversário"} já usou os ${timeoutsMax} descontos de tempo (${timeoutsLabel}).`}
        confirmLabel="Registar na mesma"
        onCancel={() => setPendingTimeout(null)}
        onConfirm={() => { const t = pendingTimeout; setPendingTimeout(null); if (t && onTimeout) onTimeout(t); }}
      />
      {/* Score panel */}
      <Panel style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 20 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>
              {clubName ?? "HOME"}
            </span>
            <span style={{ fontFamily: MONO, fontSize: 38, fontWeight: 700, lineHeight: 1, color: "var(--text)" }}>
              {session.home_score}
            </span>
          </div>
          <span style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: "var(--muted)", paddingBottom: 4 }}>:</span>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>
              PTS (OPP.)
            </span>
            <span style={{ fontFamily: MONO, fontSize: 38, fontWeight: 700, lineHeight: 1, color: "var(--text)" }}>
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
      <Panel style={{ minWidth: 300, display: "flex", flexDirection: "column", gap: 8 }}>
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
        <span style={{ fontFamily: MONO, fontSize: 32, fontWeight: 700, lineHeight: 1, color: "var(--text)" }}>
          {formatClock(clockSecs)}
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={running ? onStopClock : onStartClock}
            style={{
              flex: 1, height: 52, minWidth: 130, borderRadius: 12, border: "none", cursor: "pointer",
              fontFamily: SANS, fontSize: 18, fontWeight: 800,
              ...clockButtonColors(running),
            }}
          >
            {running ? "■ Parar" : "▶ Iniciar"}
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
                  title={`${used}/${timeoutsMax} usados (${timeoutsLabel})`}
                  style={{
                    flex: 1, height: 34, borderRadius: 10, cursor: "pointer",
                    fontFamily: SANS, fontSize: 12, fontWeight: 700,
                    background: exhausted ? "var(--dangerSoft)" : "var(--chip)",
                    border: `1px solid ${exhausted ? "var(--danger)" : "var(--line)"}`,
                    color: exhausted ? "var(--danger)" : "var(--text)",
                  }}
                >
                  Timeout {team === "home" ? "nós" : "adv."} ({used}/{timeoutsMax})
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
    fontFamily: SANS, fontWeight: 800, fontSize: 12, height: 38, borderRadius: 10,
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
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>PONTOS</span>
          <div style={{ display: "flex", gap: 6 }}>
            {([1, 2, 3] as const).map(pts => (
              <button key={pts} onClick={() => onRecordOpponentPoints(pts)} disabled={recording}
                style={{ ...accentBtn, width: 48 }}>+{pts}</button>
            ))}
            {([1, 2, 3] as const).map(pts => (
              <button key={`miss${pts}`} onClick={() => onRecordOpponentMiss(pts)} disabled={recording}
                title={`Adversário falhou ${pts === 1 ? "lance livre (FT)" : `${pts}PT`}`}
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
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)", textTransform: "uppercase", fontFamily: SANS }}>FALTAS DO ADVERSÁRIO</span>
          <div style={{ display: "flex", gap: 6 }}>
            {(["foul_def","foul_of","foul_tec","foul_anti"] as FoulType[]).map((t, i) => (
              <button key={t} onClick={() => onRecordOpponentFoul(t)} disabled={recording}
                style={{ ...dangerBtn, padding: "0 12px" }}>
                {["DEFENSIVA","OFENSIVA","TÉCNICA","ANTIDESP."][i]}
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
    gap: 2, height: "100%", minHeight: 44, borderRadius: 10, border: "1px solid",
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
      width: 300, flexShrink: 0, height: "100%",
      background: "var(--panel)", border: "1px solid var(--line)",
      borderRadius: 16, padding: 12,
      display: "flex", flexDirection: "column", gap: 8, minHeight: 0,
    }}>
      {/* Header */}
      {player ? (
        <div style={{ fontFamily: SANS, fontSize: 13, fontWeight: 700, color: "var(--text)", flexShrink: 0 }}>
          <span style={{ fontFamily: MONO, color: "var(--muted)" }}>#{player.jersey_number}</span>
          {" "}{player.user.name}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, flexShrink: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", fontFamily: SANS }}>
            — Nenhum jogador escolhido
          </span>
          <span style={{ fontSize: 11, color: "var(--muted)", fontFamily: SANS }}>
            Toca num jogador em campo
          </span>
        </div>
      )}

      {/* 2-column grid of action buttons, filling the remaining height */}
      <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "1fr 1fr", gridAutoRows: "1fr", gap: 6 }}>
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

// ── Main Layout 1a ────────────────────────────────────────────────────────────
// Note: the always-on play log panel was removed from the default view — it duplicated
// the "↶ Histórico / Anular" overlay (page.tsx / LivePrefsBar), which shows the full list,
// filter by period and undo. Removing it was one of the height savings needed to fit the
// whole scorer in one screen on a tablet, without scrolling, in full screen mode.

export function Layout1a({
  session, roster, onCourt, bench, plays, derivedStats, clockSecs, recording,
  homeFouls, awayFouls, awayRebOff, awayRebDef,
  onRecordPlay, onRecordOpponentPoints, onRecordOpponentMiss, onRecordOpponentFoul, onRecordOpponentReb, onRecordOpponentTurnover,
  onStartClock, onStopClock, onNextPeriod, onFinish, onSubstitute, onSetLineup, onUndoPlay, onTimeout, clubName,
}: Layout1aProps) {
  const [selectedPlayer, setSelectedPlayer] = useState<PlayerWithUser | null>(null);
  const [subOverlayOpen, setSubOverlayOpen] = useState(false);
  const awayTurnovers = plays.filter((p) => !p.is_home_team && p.event_type === "turnover" && !(p as { deleted_at?: string | null }).deleted_at).length;
  const { home: homeTimeouts, away: awayTimeouts, max: timeoutsMax, label: timeoutsLabel } = deriveTimeouts(plays, session.current_period);

  function getStats(pid: string) { return derivedStats.get(pid); }

  function handleCourtTap(player: PlayerWithUser) {
    setSelectedPlayer((prev) => prev?.user_id === player.user_id ? null : player);
  }

  async function handleAction(event: PlayEventType) {
    if (!selectedPlayer) return;
    const ok = await onRecordPlay(event, selectedPlayer.user_id);
    // keep the player selected if the tap was not accepted (e.g. previous action still saving)
    if (ok) setSelectedPlayer(null);
  }

  const playerCardStyle = (p: PlayerWithUser): React.CSSProperties => {
    const isSelected = selectedPlayer?.user_id === p.user_id;
    return {
      display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 6,
      padding: "10px 12px", borderRadius: 14, height: "100%", minHeight: 72, width: "100%",
      textAlign: "left", cursor: "pointer", transition: "all 0.12s", overflow: "hidden",
      background: isSelected ? "var(--accentSoft)" : "var(--panel)",
      border: isSelected ? "2px solid var(--accent)" : "2px solid var(--line)",
      boxShadow: isSelected ? "0 0 0 3px oklch(0.5 0.14 150 / 0.2)" : undefined,
    };
  };

  return (
    <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10, fontFamily: SANS, flex: 1, minHeight: 0, overflow: "hidden" }}>

      {/* Scoreboard */}
      <div style={{ flexShrink: 0 }}>
        <Scoreboard1a
          session={session} clockSecs={clockSecs} homeFouls={homeFouls}
          awayFouls={awayFouls} awayRebOff={awayRebOff} awayRebDef={awayRebDef}
          homeTimeouts={homeTimeouts} awayTimeouts={awayTimeouts} timeoutsMax={timeoutsMax} timeoutsLabel={timeoutsLabel}
          onStartClock={onStartClock} onStopClock={onStopClock} onNextPeriod={onNextPeriod} onFinish={onFinish}
          onTimeout={onTimeout} clubName={clubName}
        />
      </div>

      {/* Opponent bar */}
      <div style={{ flexShrink: 0 }}>
        <OpponentBar
          session={session} awayFouls={awayFouls} awayRebOff={awayRebOff} awayRebDef={awayRebDef} awayTurnovers={awayTurnovers}
          recording={recording}
          onRecordOpponentPoints={onRecordOpponentPoints}
          onRecordOpponentMiss={onRecordOpponentMiss}
          onRecordOpponentFoul={onRecordOpponentFoul}
          onRecordOpponentReb={onRecordOpponentReb}
          onRecordOpponentTurnover={onRecordOpponentTurnover}
        />
      </div>

      {/* ON COURT section — fills whatever height remains, no scrolling */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <SectionLabel>
          ON COURT · {onCourt.length}/5 · tap a player, then an action
        </SectionLabel>

        <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 14, alignItems: "stretch" }}>
          {/* Court players grid — rows share the available height equally */}
          <div style={{ flex: 1, minWidth: 0, display: "grid", gridTemplateColumns: "1fr 1fr", gridAutoRows: "1fr", gap: 8 }}>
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
                    <span style={{ fontFamily: MONO, fontSize: 18, fontWeight: 700, color: "var(--muted)" }}>
                      #{player.jersey_number ?? "–"}
                    </span>
                    <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>
                      {player.user.name}
                    </span>
                    {fouls >= FOUL_OUT_LIMIT && (
                      <span style={{
                        marginLeft: "auto", padding: "2px 8px", borderRadius: 999,
                        background: "var(--danger)", color: "white", fontSize: 9, fontWeight: 800,
                        letterSpacing: "0.04em", whiteSpace: "nowrap",
                      }}>
                        ⚠ 5 FALTAS · FORA
                      </span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 14 }}>
                    {[["MIN", formatMinutes(stats?.secs_played)], ["PTS", pts], ["REB", reb], ["AST", ast], ["PF", fouls]].map(([lbl, val]) => (
                      <div key={lbl as string} style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                        <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.1em", color: "var(--muted)" }}>{lbl}</span>
                        <span style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: "var(--text)" }}>{val}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    {[1,2,3,4,5].map((i) => (
                      <span key={i} style={{
                        width: 7, height: 7, borderRadius: "50%", display: "inline-block",
                        background: i <= fouls
                          ? (fouls >= 4 ? "var(--danger)" : "var(--accent)")
                          : "var(--dim)",
                      }} />
                    ))}
                  </div>
                </button>
              );
            })}
            {/* Substitutions — shown as a 6th "player" card in the free cell */}
            <button
              onClick={() => setSubOverlayOpen(true)}
              aria-label="Substituições"
              style={{
                fontFamily: SANS, cursor: "pointer", display: "flex", flexDirection: "column",
                alignItems: "center", justifyContent: "center", gap: 6, padding: 12, borderRadius: 14,
                background: "var(--accentSoft)", border: "2px dashed var(--accent)", color: "var(--text)",
              }}
            >
              <span style={{ fontSize: 34, lineHeight: 1 }}>🔁</span>
              <span style={{ fontSize: 16, fontWeight: 800 }}>Substituições</span>
              <span style={{ fontSize: 12, fontWeight: 600, color: "var(--muted)" }}>
                {bench.length} no banco
              </span>
            </button>
          </div>

          {/* Action panel */}
          <ActionPanel
            player={selectedPlayer}
            recording={recording}
            onAction={handleAction}
          />
        </div>
      </div>

      {subOverlayOpen && (
        <SubstitutionOverlay
          onCourt={onCourt}
          bench={bench}
          derivedStats={derivedStats}
          recording={recording}
          onSubstitute={onSubstitute}
          onSetLineup={onSetLineup}
          onClose={() => setSubOverlayOpen(false)}
        />
      )}
    </div>
  );
}
