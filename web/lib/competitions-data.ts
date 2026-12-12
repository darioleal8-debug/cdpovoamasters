import { withGameDates } from "@/lib/liga/news-date";
import { loadTeamRoster, type RosterPlayer } from "@/lib/liga/roster";
import { resolveScope, NO_CLUB } from "@/lib/supabase/club-scope";
import { leagueTeamNameForClub } from "@/lib/auth/club";
import { createUnscopedAdminClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";
import { computeStandings, groupStandingsBySeries, normalizeName, parseGameMeta, type SeriesStandings, type Competition, type LeagueGameResult, type LeagueTeam, type PublicGame, type StandingRow } from "@/types/competitions";

// ─── Competition ─────────────────────────────────────────────────────────────

export async function getCompetitionBySlug(slug: string): Promise<Competition | null> {
  const supabase = await createUnscopedAdminClient();
  const { data } = await supabase
    .from("competitions")
    .select("*")
    .eq("slug", slug)
    .eq("is_public", true)
    .single();
  return data ?? null;
}

// ─── Teams ───────────────────────────────────────────────────────────────────

export async function getOurTeamName(): Promise<string> {
  const supabase = await createUnscopedAdminClient();
  // Equipa da Liga do clube do utilizador (clubs.league_team_id); sem sessão/associação: is_our_team
  const scope = await resolveScope();
  if (scope && scope.clubId !== NO_CLUB) {
    const name = await leagueTeamNameForClub(supabase, scope.clubId);
    if (name) return name;
  }
  const { data } = await supabase
    .from("league_teams")
    .select("name")
    .eq("is_our_team", true)
    .single();
  return data?.name ?? "CD Póvoa";
}

export async function getLeagueTeams(competitionKey: string): Promise<string[]> {
  const supabase = await createUnscopedAdminClient();
  const { data } = await supabase
    .from("league_teams")
    .select("name")
    .eq("is_placeholder", false)
    .order("name", { ascending: true });
  return (data ?? []).map((t) => t.name);
}

export async function getLeagueTeamsWithDetails(): Promise<LeagueTeam[]> {
  const supabase = await createUnscopedAdminClient();
  const { data } = await supabase
    .from("league_teams")
    .select("*")
    .order("is_our_team", { ascending: false })
    .order("name");
  return (data ?? []) as LeagueTeam[];
}

export async function getTeamBySlug(slug: string): Promise<LeagueTeam | null> {
  const supabase = await createUnscopedAdminClient();
  const { data } = await supabase
    .from("league_teams")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  return (data as LeagueTeam) ?? null;
}

/** Plantel público de uma equipa (jogadores ativos registados pelo delegado). */
export async function getTeamRoster(teamId: string): Promise<RosterPlayer[]> {
  try {
    const supabase = await createUnscopedAdminClient();
    return await loadTeamRoster(supabase, teamId);
  } catch {
    return [];
  }
}

// ─── Games (events + merged result/submission state) ─────────────────────────

type EventRow = {
  id: string;
  event_date: string;
  event_time: string | null;
  location: string | null;
  description: string | null;
  season_id: string;
  opponent: string | null;
  competition: string | null;
};

type GameSessionRow = {
  id: string;
  event_id: string;
  status: string;
};

export async function getCompetitionGames(
  competitionKey: string,
  seasonId: string
): Promise<PublicGame[]> {
  const supabase = await createUnscopedAdminClient();
  const ourTeam = await getOurTeamName();

  const [eventsRes, resultsRes, sessionsRes, pendingRes] = await Promise.all([
    supabase
      .from("events")
      .select("id, event_date, event_time, location, description, season_id, opponent, competition")
      .eq("type", "jogo")
      .eq("competition", competitionKey)
      .eq("season_id", seasonId)
      .is("deleted_at", null)
      .order("event_date", { ascending: true }),

    supabase
      .from("league_game_results")
      .select("*"),

    supabase
      .from("game_sessions")
      .select("id, event_id, status")
      .in("status", ["live", "scheduled"]),

    supabase
      .from("result_submissions")
      .select("event_id, status")
      .eq("status", "pending"),
  ]);

  const events: EventRow[] = eventsRes.data ?? [];
  const results: LeagueGameResult[] = resultsRes.data ?? [];
  const sessions: GameSessionRow[] = sessionsRes.data ?? [];
  const pending: { event_id: string; status: string }[] = pendingRes.data ?? [];

  const resultByEventId = new Map(results.map((r) => [r.event_id, r]));
  const liveSessionByEventId = new Map(
    sessions.filter((s) => s.status === "live").map((s) => [s.event_id, s])
  );
  const pendingCountByEventId = pending.reduce((acc, p) => {
    acc.set(p.event_id, (acc.get(p.event_id) ?? 0) + 1);
    return acc;
  }, new Map<string, number>());

  // syntheticJornada: só adicionar offset entre voltas se a numeração reiniciar
  // (quando já é contínua, e.g. volta 2 começa em J6, não aplicar offset)
  const jornadaByVolta = new Map<number, Set<number>>();
  for (const e of events) {
    const m = parseGameMeta(e.description);
    if (m?.jornada != null && m?.volta != null) {
      if (!jornadaByVolta.has(m.volta)) jornadaByVolta.set(m.volta, new Set());
      jornadaByVolta.get(m.volta)!.add(m.jornada);
    }
  }
  const voltaList = Array.from(jornadaByVolta.keys()).sort((a, b) => a - b);
  let jornadasRestart = false;
  outer: for (let i = 1; i < voltaList.length; i++) {
    const prev = jornadaByVolta.get(voltaList[i - 1])!;
    for (const j of jornadaByVolta.get(voltaList[i])!) {
      if (prev.has(j)) { jornadasRestart = true; break outer; }
    }
  }

  const voltaOffsets = new Map<number, number>();
  let maxJornada = 0;
  if (jornadasRestart) {
    for (const e of events) {
      const m = parseGameMeta(e.description);
      if (!m?.jornada || !m?.volta) continue;
      const v = m.volta;
      if (!voltaOffsets.has(v)) voltaOffsets.set(v, maxJornada);
      const synthetic = voltaOffsets.get(v)! + m.jornada;
      if (synthetic > maxJornada) maxJornada = synthetic;
    }
  } else {
    // Numeração já contínua — offset zero para todas as voltas
    for (const e of events) {
      const m = parseGameMeta(e.description);
      if (m?.volta != null) voltaOffsets.set(m.volta, 0);
      if (m?.jornada != null && m.jornada > maxJornada) maxJornada = m.jornada;
    }
  }

  return events.map((e): PublicGame => {
    const meta = parseGameMeta(e.description);
    const result = resultByEventId.get(e.id) ?? null;
    const liveSession = liveSessionByEventId.get(e.id);
    const pendingCount = pendingCountByEventId.get(e.id) ?? 0;

    const homeTeam = meta?.home_team ?? ourTeam;
    const awayTeam = meta?.away_team ?? (e.opponent ?? "Adversário");

    const volta = meta?.volta ?? null;
    const jornada = meta?.jornada ?? null;
    const offset = volta !== null && voltaOffsets.has(volta) ? voltaOffsets.get(volta)! : 0;
    const syntheticJornada = jornada !== null ? offset + jornada : 0;

    const isOurGame =
      homeTeam.toLowerCase().includes("póvoa") ||
      awayTeam.toLowerCase().includes("póvoa") ||
      homeTeam === ourTeam ||
      awayTeam === ourTeam;

    let resultStatus: PublicGame["result_status"] = "no_result";
    if (liveSession) resultStatus = "live";
    else if (result) resultStatus = "approved";
    else if (pendingCount > 0) resultStatus = "pending";

    return {
      id: e.id,
      event_date: e.event_date,
      event_time: e.event_time,
      location: e.location,
      home_team: homeTeam,
      away_team: awayTeam,
      jornada,
      volta,
      syntheticJornada,
      result: result ? { home_score: result.home_score, away_score: result.away_score } : null,
      result_status: resultStatus,
      pending_count: pendingCount,
      live_game_url: liveSession ? `/live/${liveSession.id}` : null,
      is_our_game: isOurGame,
      is_test: meta?.is_test === true,
      competition: e.competition,
    };
  });
}

// ─── Standings ────────────────────────────────────────────────────────────────

// Equipas ativas na temporada (via season_teams). Fallback: todas as não-placeholder.
async function fetchActiveSeasonTeams(
  competitionId: string,
  supabase: Awaited<ReturnType<typeof createUnscopedAdminClient>>
): Promise<Pick<LeagueTeam, "id" | "name" | "normalized_name">[]> {
  const fallback = async () => {
    const { data } = await supabase
      .from("league_teams")
      .select("id, name, normalized_name")
      .eq("is_placeholder", false);
    return (data ?? []) as Pick<LeagueTeam, "id" | "name" | "normalized_name">[];
  };

  const { data: stRows, error } = await supabase
    .from("season_teams")
    .select("team_id")
    .eq("competition_id", competitionId)
    .eq("active", true);

  // Graceful fallback if season_teams table not yet migrated
  if (error) return fallback();

  const ids = (stRows ?? []).map((r: { team_id: string }) => r.team_id);
  if (ids.length === 0) return fallback();

  const { data } = await supabase
    .from("league_teams")
    .select("id, name, normalized_name")
    .in("id", ids)
    .order("name");
  return (data ?? []) as Pick<LeagueTeam, "id" | "name" | "normalized_name">[];
}

export async function getStandings(competitionId: string): Promise<StandingRow[]> {
  const supabase = await createUnscopedAdminClient();
  const [resultsRes, seedTeams] = await Promise.all([
    supabase
      .from("league_game_results")
      .select("home_team_name, away_team_name, home_score, away_score")
      .eq("competition_id", competitionId),
    fetchActiveSeasonTeams(competitionId, supabase),
  ]);
  return computeStandings(resultsRes.data ?? [], seedTeams);
}

export type StandingRowWithForm = StandingRow & { form: ("V" | "E" | "D")[] };

export async function getStandingsWithForm(competitionId: string): Promise<StandingRowWithForm[]> {
  const supabase = await createUnscopedAdminClient();
  const [resultsRes, seedTeams] = await Promise.all([
    supabase
      .from("league_game_results")
      .select("home_team_name, away_team_name, home_score, away_score, approved_at, events(event_date, event_time)")
      .eq("competition_id", competitionId)
      .order("approved_at", { ascending: false }),
    fetchActiveSeasonTeams(competitionId, supabase),
  ]);

  type EventRef = { event_date: string | null; event_time: string | null };
  const raw = (resultsRes.data ?? []) as unknown as {
    home_team_name: string; away_team_name: string;
    home_score: number; away_score: number; approved_at: string;
    events: EventRef | EventRef[] | null;
  }[];

  // Mais recente primeiro, pela data do jogo (e não pela data de aprovação do resultado)
  const gameKey = (r: (typeof raw)[number]) => {
    const ev = Array.isArray(r.events) ? r.events[0] : r.events;
    return ev?.event_date ? `${ev.event_date}T${ev.event_time ?? "00:00"}` : r.approved_at;
  };
  const results = [...raw].sort((a, b) => gameKey(b).localeCompare(gameKey(a)));

  const standings = computeStandings(results, seedTeams);

  return standings.map((s) => ({
    ...s,
    form: results
      .filter((r) => {
        const norm = normalizeName(s.team_name);
        return normalizeName(r.home_team_name) === norm || normalizeName(r.away_team_name) === norm;
      })
      .slice(0, 5)
      .map((r) => {
        const norm = normalizeName(s.team_name);
        const isHome = normalizeName(r.home_team_name) === norm;
        const own = isHome ? r.home_score : r.away_score;
        const opp = isHome ? r.away_score : r.home_score;
        return (own > opp ? "V" : own < opp ? "D" : "E") as "V" | "E" | "D";
      }),
  }));
}

// ─── Séries ──────────────────────────────────────────────────────────────────

/** team_id → letra da série, para as equipas ativas da competição. */
export async function getSeriesByTeamId(competitionId: string): Promise<Map<string, string | null>> {
  const supabase = await createUnscopedAdminClient();
  const { data, error } = await supabase
    .from("season_teams")
    .select("team_id, series")
    .eq("competition_id", competitionId)
    .eq("active", true);
  if (error) return new Map();
  return new Map(
    (data ?? []).map((r: { team_id: string; series: string | null }) => [r.team_id, r.series ?? null])
  );
}

export async function getStandingsBySeries(competitionId: string): Promise<SeriesStandings[]> {
  const [standings, seriesMap] = await Promise.all([
    getStandings(competitionId),
    getSeriesByTeamId(competitionId),
  ]);
  return groupStandingsBySeries(standings, seriesMap);
}

export async function getStandingsWithFormBySeries(
  competitionId: string
): Promise<SeriesStandings<StandingRowWithForm>[]> {
  const [standings, seriesMap] = await Promise.all([
    getStandingsWithForm(competitionId),
    getSeriesByTeamId(competitionId),
  ]);
  return groupStandingsBySeries(standings, seriesMap);
}

export async function getTeamNames(competitionId: string): Promise<string[]> {
  const supabase = await createUnscopedAdminClient();
  const teams = await fetchActiveSeasonTeams(competitionId, supabase);
  return teams.map((t) => t.name).sort((a, b) => a.localeCompare(b, "pt"));
}

export async function getTeamLogos(): Promise<Record<string, string | null>> {
  const supabase = await createUnscopedAdminClient();
  const { data } = await supabase
    .from("league_teams")
    .select("name, logo_url")
    .eq("is_placeholder", false);
  const map: Record<string, string | null> = {};
  for (const t of data ?? []) {
    map[t.name] = t.logo_url ?? null;
  }
  return map;
}

// ─── Admin: pending submissions ───────────────────────────────────────────────

export type AdminSubmission = {
  id: string;
  event_id: string;
  competition_id: string | null;
  home_team_name: string;
  away_team_name: string;
  home_score: number;
  away_score: number;
  submitted_by_name: string;
  submitted_by_team: string | null;
  submitted_by_contact: string | null;
  notes: string | null;
  submitted_at: string;
  status: string;
  rejection_reason: string | null;
  event: { event_date: string; event_time: string | null; location: string | null } | null;
};

export async function getPendingSubmissions(): Promise<AdminSubmission[]> {
  const supabase = await createUnscopedAdminClient();
  const { data } = await supabase
    .from("result_submissions")
    .select(`
      id, event_id, competition_id,
      home_team_name, away_team_name, home_score, away_score,
      submitted_by_name, submitted_by_team, submitted_by_contact,
      notes, submitted_at, status, rejection_reason,
      event:events(event_date, event_time, location)
    `)
    .eq("status", "pending")
    .order("submitted_at", { ascending: false });
  return (data ?? []) as unknown as AdminSubmission[];
}

export async function getPendingSubmissionCount(): Promise<number> {
  const supabase = await createUnscopedAdminClient();
  const { count } = await supabase
    .from("result_submissions")
    .select("*", { count: "exact", head: true })
    .eq("status", "pending");
  return count ?? 0;
}

export async function getSubmission(id: string): Promise<AdminSubmission | null> {
  const supabase = await createUnscopedAdminClient();
  const { data } = await supabase
    .from("result_submissions")
    .select(`
      id, event_id, competition_id,
      home_team_name, away_team_name, home_score, away_score,
      submitted_by_name, submitted_by_team, submitted_by_contact,
      notes, submitted_at, status, rejection_reason,
      event:events(event_date, event_time, location)
    `)
    .eq("id", id)
    .single();
  return (data as unknown as AdminSubmission) ?? null;
}

// ─── Notícias Liga INATEL ─────────────────────────────────────────────────────
// Lê da tabela `news` (category='Liga INATEL'). A tabela `noticias` está deprecated.

export type NoticiaPublic = {
  id: string;
  slug: string;
  game_id: string | null;
  title: string;
  excerpt: string;
  body: string;
  cover_image_url: string | null;
  home_team_name: string | null;
  away_team_name: string | null;
  published_at: string | null;
  created_at: string;
  /** Data do jogo; data de publicação se a notícia não tiver jogo. */
  display_date: string | null;
};

export async function getLatestNoticias(limit = 4): Promise<NoticiaPublic[]> {
  // Cliente sem sessão: um token expirado do visitante não pode esconder notícias públicas
  const supabase = createPublicClient();
  const { data } = await supabase
    .from("news")
    .select("id, slug, game_id, title, excerpt, body, cover_image_url, home_team_name, away_team_name, published_at, created_at")
    .eq("category", "Liga INATEL")
    .eq("is_published", true)
    .order("published_at", { ascending: false })
    .limit(500);
  // A ordem é pela data do jogo, por isso o corte faz-se depois de ordenar
  const dated = await withGameDates((data ?? []) as Omit<NoticiaPublic, "display_date">[]);
  return dated.slice(0, limit);
}
