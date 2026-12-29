"use client";

import { useEffect, useState, useCallback } from "react";
import { periodLabel } from "@/lib/stats/terminology";
import { ClubName } from "@/lib/club-context";
import { useParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { computeClockSecs, formatClock } from "@/hooks/use-live-game";
import { computeSecondsPlayed, formatMinutes, type CourtStint } from "@/lib/live/minutes";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { GameSession, PlayerGameStatsWithUser, PlayByPlay } from "@/types/database";

function pct(made: number, att: number) {
  return att > 0 ? `${Math.round((made / att) * 100)}%` : "—";
}

const EVENT_LABELS: Record<string, string> = {
  "2pt_made": "2P ✓", "2pt_miss": "2P ✗",
  "3pt_made": "3P ✓", "3pt_miss": "3P ✗",
  "ft_made": "FT ✓", "ft_miss": "FT ✗",
  "rebound_off": "OREB", "rebound_def": "DREB",
  "assist": "AST", "steal": "STL", "block": "BLK",
  "turnover": "TOV", "foul_committed": "PF",
  "foul_def": "Falta defensiva", "foul_of": "Falta ofensiva",
  "foul_tec": "Falta técnica", "foul_anti": "Falta antidesportiva",
  "foul_drawn": "PFD", "substitution_in": "Substituição",
  "timeout": "Desconto de tempo", "game_start": "🏀 Início",
  "period_end": "Fim Período", "game_end": "🏁 Fim Jogo",
};

interface PlayerRow extends PlayerGameStatsWithUser {
  jersey_number?: number | null;
}

export default function SpectatorPage() {
  const params = useParams<{ id: string }>();
  const supabase = createClient();

  const [session,    setSession]    = useState<GameSession | null>(null);
  const [stats,      setStats]      = useState<PlayerRow[]>([]);
  const [plays,      setPlays]      = useState<PlayByPlay[]>([]);
  const [stints,     setStints]     = useState<CourtStint[]>([]);
  const [clockSecs,  setClockSecs]  = useState(480);
  const [loading,    setLoading]    = useState(true);

  const loadAll = useCallback(async () => {
    // players.name foi removido na migration 041 — enriquecer via v_roster
    const [sessRes, statsRes, playsRes, stintsRes] = await Promise.all([
      supabase.from("game_sessions").select("*").eq("id", params.id).single(),
      supabase.from("player_game_stats").select("*").eq("game_session_id", params.id),
      supabase.from("play_by_play").select("*").eq("game_session_id", params.id)
        .is("deleted_at", null) // plays undone by the scorer must not show in the public feed
        .order("created_at", { ascending: false }).limit(20),
      supabase.from("player_court_stints")
        .select("player_id, period, entry_clock_secs, exit_clock_secs")
        .eq("game_session_id", params.id),
    ]);
    if (stintsRes.data) setStints(stintsRes.data as CourtStint[]);

    if (sessRes.data) {
      const sess = sessRes.data as GameSession;
      setSession(sess);
      setClockSecs(computeClockSecs(sess));
    }

    const rawStats = (statsRes.data ?? []) as (PlayerGameStatsWithUser & { player_id: string })[];
    const playerIds = [...new Set(rawStats.map((s) => s.player_id))];
    const { data: rosterRows } = playerIds.length > 0
      ? await supabase.from("v_roster_public").select("player_id, name").in("player_id", playerIds)
      : { data: [] };
    const nameById = new Map((rosterRows ?? []).map((r) => [r.player_id as string, r.name as string]));
    setStats(rawStats.map((s) => ({ ...s, user: { id: s.player_id, name: nameById.get(s.player_id) ?? "?" } })) as PlayerRow[]);

    setPlays(playsRes.data ?? []);
    setLoading(false);
  }, [params.id]);

  useEffect(() => { loadAll(); }, [loadAll]);

  useEffect(() => {
    const channel = supabase
      .channel(`spectator-${params.id}`)
      .on("postgres_changes",
        { event: "*", schema: "public", table: "game_sessions", filter: `id=eq.${params.id}` },
        (payload) => { setSession(payload.new as GameSession); })
      .on("postgres_changes",
        { event: "*", schema: "public", table: "player_game_stats", filter: `game_session_id=eq.${params.id}` },
        () => { loadAll(); })
      .on("postgres_changes",
        { event: "*", schema: "public", table: "play_by_play", filter: `game_session_id=eq.${params.id}` }, // UPDATE = play undone
        () => {
          supabase.from("play_by_play").select("*").eq("game_session_id", params.id)
            .is("deleted_at", null)
            .order("created_at", { ascending: false }).limit(20)
            .then(({ data }) => setPlays(data ?? []));
        })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [params.id]);

  // Rede de segurança caso o Realtime não entregue: relê tudo a cada 5s
  // enquanto o jogo não terminou e a página está visível.
  useEffect(() => {
    if (session?.status === "finished") return;
    const tick = () => { if (document.visibilityState === "visible") loadAll(); };
    const id = window.setInterval(tick, 5000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [session?.status, loadAll]);

  useEffect(() => {
    if (!session?.clock_running) return;
    const interval = setInterval(() => setClockSecs(computeClockSecs(session)), 500);
    return () => clearInterval(interval);
  }, [session?.clock_running, session?.clock_started_at, session?.clock_elapsed_secs]);

  useEffect(() => {
    if (session) setClockSecs(computeClockSecs(session));
  }, [session?.clock_elapsed_secs, session?.clock_running]);

  const isLive = session?.status === "live";
  const nameByPlayer = new Map(stats.map((p) => [p.player_id, (p.user?.name ?? "").split(" ")[0]]));
  const sorted = [...stats].sort((a, b) => b.pts - a.pts);
  const secsById = computeSecondsPlayed(stints, session?.current_period ?? 1, Math.floor(clockSecs), isLive);

  if (loading) {
    return (
      <div className="min-h-screen bg-cdpovoa-primary p-4 space-y-4">
        <Skeleton className="h-32 w-full rounded-xl bg-white/10" />
        <Skeleton className="h-64 w-full rounded-xl bg-white/10" />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-cdpovoa-primary flex items-center justify-center text-white">
        <p className="text-white/60">Jogo não encontrado.</p>
      </div>
    );
  }

  return (
    <div
      className="text-white pb-8"
      style={{ minHeight: "100dvh", background: "var(--cdpovoa-primary, #0A1220)" }}
    >
      {/* ── Scoreboard ─────────────────────────────────── */}
      <div className="sticky top-0 z-10 border-b border-white/10 px-4 py-4"
        style={{ background: "var(--cdpovoa-primary, #0A1220)" }}>
        <Link href="/liga-inatel" className="block text-center text-[0.65rem] uppercase tracking-widest text-white/40 mb-2 no-underline">
          ← Liga INATEL
        </Link>
        <div className="flex items-center justify-center gap-2 mb-2">
          <Badge className={isLive ? "bg-green-500 animate-pulse" : "bg-white/20"}>
            {isLive ? "● AO VIVO" : session.status === "finished" ? "FINAL" : "Por iniciar"}
          </Badge>
          {session.current_period && (
            <span className="text-sm text-white/60">{periodLabel(session.current_period)}</span>
          )}
          {isLive && (
            <span className={`text-sm font-mono font-bold ${clockSecs <= 30 ? "text-red-400" : "text-white/80"}`}>
              {formatClock(clockSecs)}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between">
          <div className="text-center flex-1">
            <p className="text-xs text-white/40 uppercase tracking-widest mb-1"><ClubName /></p>
            <p className="text-6xl font-black tabular-nums leading-none">{session.home_score}</p>
          </div>
          <div className="text-3xl font-bold text-white/30 px-4">–</div>
          <div className="text-center flex-1">
            <p className="text-xs text-white/40 uppercase tracking-widest mb-1 truncate max-w-[120px] mx-auto">
              {session.opponent_name}
            </p>
            <p className="text-6xl font-black tabular-nums leading-none">{session.away_score}</p>
          </div>
        </div>
      </div>

      {/* ── Player stats table ──────────────────────────── */}
      {sorted.length > 0 && (
        <div className="px-3 pt-4">
          <p className="text-[0.65rem] uppercase tracking-widest text-white/40 mb-2">Estatísticas</p>
          <div className="overflow-x-auto rounded-xl bg-white/5 border border-white/10">
            <table className="w-full text-xs whitespace-nowrap">
              <thead>
                <tr className="border-b border-white/10">
                  <th className="text-left px-3 py-2 text-white/60 font-medium">Jogador</th>
                  {stints.length > 0 && <th className="px-2 py-2 text-center text-white/60 font-medium">MIN</th>}
                  <th className="px-2 py-2 text-center text-white/60 font-medium">PTS</th>
                  <th className="px-2 py-2 text-center text-white/60 font-medium">REB</th>
                  <th className="px-2 py-2 text-center text-white/60 font-medium">AST</th>
                  <th className="px-2 py-2 text-center text-white/60 font-medium">STL</th>
                  <th className="px-2 py-2 text-center text-white/60 font-medium">BLK</th>
                  <th className="px-2 py-2 text-center text-white/60 font-medium">TOV</th>
                  <th className="px-2 py-2 text-center text-white/60 font-medium">PF</th>
                  <th className="px-2 py-2 text-center text-white/60 font-medium">PFD</th>
                  <th className="px-2 py-2 text-center text-white/60 font-medium">2P%</th>
                  <th className="px-2 py-2 text-center text-white/60 font-medium">3P%</th>
                  <th className="px-2 py-2 text-center text-white/60 font-medium">EFF</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p, i) => (
                  <tr key={p.player_id} className={`border-b border-white/5 ${i === 0 ? "bg-white/10" : ""}`}>
                    <td className="px-3 py-2 font-medium text-white">
                      {p.jersey_number !== undefined && p.jersey_number !== null && (
                        <span className="mr-1 text-white/40">#{p.jersey_number}</span>
                      )}
                      {(p.user?.name ?? "—").split(" ").slice(0, 2).join(" ")}
                    </td>
                    {stints.length > 0 && <td className="px-2 py-2 text-center text-white/80 tabular-nums">{formatMinutes(secsById.get(p.player_id))}</td>}
                    <td className={`px-2 py-2 text-center tabular-nums font-bold ${p.pts >= 10 ? "text-green-400" : "text-white"}`}>{p.pts}</td>
                    <td className="px-2 py-2 text-center text-white/80 tabular-nums">{p.reb_off + p.reb_def}</td>
                    <td className="px-2 py-2 text-center text-white/80 tabular-nums">{p.ast}</td>
                    <td className="px-2 py-2 text-center text-white/80 tabular-nums">{p.stl}</td>
                    <td className="px-2 py-2 text-center text-white/80 tabular-nums">{p.blk}</td>
                    <td className="px-2 py-2 text-center text-white/80 tabular-nums">{p.tov}</td>
                    <td className="px-2 py-2 text-center text-white/80 tabular-nums">{p.fouls_committed ?? 0}</td>
                    <td className="px-2 py-2 text-center text-white/80 tabular-nums">{p.fouls_drawn ?? 0}</td>
                    <td className="px-2 py-2 text-center text-white/60 tabular-nums">{pct(p.fg2_made, p.fg2_att)}</td>
                    <td className="px-2 py-2 text-center text-white/60 tabular-nums">{pct(p.fg3_made, p.fg3_att)}</td>
                    <td className="px-2 py-2 text-center font-bold text-yellow-400 tabular-nums">{Number(p.efficiency).toFixed(0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Play feed ──────────────────────────────────── */}
      {plays.length > 0 && (
        <div className="px-3 pt-5">
          <p className="text-[0.65rem] uppercase tracking-widest text-white/40 mb-2">Últimos eventos</p>
          <div className="space-y-1">
            {plays.filter((p) => !["period_start", "game_start"].includes(p.event_type)).slice(0, 15).map((p, i) => (
              <div key={p.id}
                className={`flex items-center gap-2 text-xs py-1 px-2 rounded-lg ${i === 0 ? "bg-white/15" : "bg-white/5"}`}>
                <span className="shrink-0 text-white/30 w-4 font-mono">{p.period}P</span>
                {p.game_clock && (
                  <span className="shrink-0 text-white/30 font-mono">{p.game_clock}</span>
                )}
                <span className={`flex-1 ${p.is_home_team ? "text-white/80" : "text-white/40 italic"}`}>
                  {p.is_home_team && p.player_id && nameByPlayer.get(p.player_id) && (
                    <span className="text-white/50">{nameByPlayer.get(p.player_id)} · </span>
                  )}
                  {p.description ?? (EVENT_LABELS[p.event_type] ?? p.event_type)}
                </span>
                {p.points_delta > 0 && (
                  <span className={`font-bold shrink-0 ${p.is_home_team ? "text-green-400" : "text-red-400"}`}>
                    +{p.points_delta}
                  </span>
                )}
                <span className="shrink-0 text-white/30 tabular-nums font-mono">
                  {p.home_score_after}–{p.away_score_after}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="text-center mt-8 text-white/20 text-xs">
        <ClubName /> · Atualização em tempo real
      </div>
    </div>
  );
}
