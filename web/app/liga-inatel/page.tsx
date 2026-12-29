import type { Metadata } from "next";
import Link from "next/link";
import { getCompetitionBySlug, getCompetitionGames, getStandingsBySeries, getLatestNoticias } from "@/lib/competitions-data";
import { createUnscopedAdminClient } from "@/lib/supabase/server";
import { todayInClubTz } from "@/lib/time/club-time";
import { CourtBg } from "@/components/competitions/court-bg";
import { TeamMono } from "@/components/competitions/team-mono";
import { ScoreTicker } from "@/components/competitions/score-ticker";
import { ScoreCard } from "@/components/competitions/score-card";
import { SeriesStandingsTabs } from "@/components/competitions/series-standings-tabs";
import type { PublicGame } from "@/types/competitions";
import { getCupBracket, type CupGame } from "@/lib/cup";
import { NoticiasSection } from "@/components/liga/noticias-section";
import { LiveBadge } from "@/components/competitions/live-badge";
import { InstallBanner } from "@/components/liga/pwa/install-entry";
import { TodayGamesCard, type TodayGame } from "@/components/liga/today-games-card";

export const metadata: Metadata = {
  title: "Liga INATEL",
  description: "Classificação, calendário e resultados da Liga INATEL de basquetebol.",
};

export const revalidate = 60;

const PT_DAYS_FULL = ["domingo","segunda","terça","quarta","quinta","sexta","sábado"];
const PT_MONTHS = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

function fmtDay(s: string) {
  const d = new Date(s + "T12:00:00");
  return { wd: PT_DAYS_FULL[d.getDay()].slice(0,3).toUpperCase(), day: d.getDate(), mon: PT_MONTHS[d.getMonth()] };
}

/** Retorna "HOJE" / "AMANHÃ" quando aplicável, ou o label normal */
function dayLabel(dateStr: string, todayStr: string, tomorrowStr: string): string {
  if (dateStr === todayStr) return "HOJE";
  if (dateStr === tomorrowStr) return "AMANHÃ";
  const { wd, day, mon } = fmtDay(dateStr);
  return `${wd} ${day} ${mon}`;
}

export default async function LigaInatelHomePage() {
  const competition = await getCompetitionBySlug("liga-inatel");

  if (!competition || !competition.season_id) {
    return (
      <div style={{ padding: "80px 20px", textAlign: "center", color: "#6F675F" }}>
        <p>Competição não disponível.</p>
      </div>
    );
  }

  // Datas de hoje e amanhã em hora de Lisboa
  const now = new Date();
  const todayStr    = todayInClubTz(now);
  const tomorrowDate = new Date(now.getTime() + 86_400_000);
  const tomorrowStr  = todayInClubTz(tomorrowDate);

  const supabase = await createUnscopedAdminClient();

  const [games, standingsBySeries, noticias, seasonRes, teamsRes, cup] = await Promise.all([
    getCompetitionGames(competition.competition_key ?? "Liga", competition.season_id),
    getStandingsBySeries(competition.id),
    getLatestNoticias(4),
    supabase.from("seasons").select("name").eq("id", competition.season_id).single(),
    supabase.from("league_teams").select("name, logo_url").not("logo_url", "is", null),
    getCupBracket().catch(() => null),
  ]);

  const season = seasonRes.data;
  const logoMap = new Map<string, string | null>(
    (teamsRes.data ?? []).map((t) => [t.name, t.logo_url ?? null])
  );

  const approvedGames: PublicGame[] = games.filter((g) => g.result_status === "approved");
  const futureGames: PublicGame[] = games
    .filter((g) => new Date(g.event_date + "T23:59:59") >= now)
    .sort((a, b) => new Date(a.event_date).getTime() - new Date(b.event_date).getTime());

  const nextGame = futureGames[0] ?? null;

  // Todos os jogos de hoje (ordenados pela hora) — destacados no topo
  const todayGames: TodayGame[] = games
    .filter((g) => g.event_date === todayStr && !g.is_test)
    .sort((a, b) => (a.event_time ?? "99").localeCompare(b.event_time ?? "99"))
    .map((g) => {
      const homeIsOurs = g.is_our_game && g.home_team.toLowerCase().includes("póvoa");
      const awayIsOurs = g.is_our_game && g.away_team.toLowerCase().includes("póvoa");
      return {
        id: g.id,
        event_date: g.event_date,
        event_time: g.event_time,
        location: g.location,
        home_team: g.home_team,
        away_team: g.away_team,
        homeLogo: logoMap.get(g.home_team) ?? null,
        awayLogo: logoMap.get(g.away_team) ?? null,
        jornada: g.syntheticJornada || null,
        result: g.result_status === "approved" ? g.result : null,
        ourSide: homeIsOurs ? "home" : awayIsOurs ? "away" : g.is_our_game ? "home" : null,
      };
    });

  // ── Taça da Liga INATEL (competição à parte): jogos de hoje e próximos ──
  const cupGames: CupGame[] = (cup?.rounds ?? []).flatMap((r) => r.games);
  const cupUpcoming = cupGames
    .filter((g) => g.status !== "finished" && g.date >= todayStr)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "99").localeCompare(b.time ?? "99") || a.num - b.num);
  const cupToday: TodayGame[] = cupUpcoming
    .concat(cupGames.filter((g) => g.status === "finished" && g.date === todayStr))
    .filter((g) => g.date === todayStr && g.time)
    .map((g) => ({
      id: g.id,
      event_date: g.date,
      event_time: g.time,
      location: g.venue,
      home_team: g.home.name,
      away_team: g.away.name,
      homeLogo: g.home.logoUrl,
      awayLogo: g.away.logoUrl,
      jornada: null,
      result: g.result ? { home_score: g.result.home, away_score: g.result.away } : null,
      ourSide: g.isOurGame ? (/póvoa/i.test(g.home.name) ? "home" : "away") : null,
      cup: { round: g.roundName.split(" · ")[0] },
    }));
  const todayAll: TodayGame[] = [...todayGames, ...cupToday]
    .sort((a, b) => (a.event_time ?? "99").localeCompare(b.event_time ?? "99"));

  const maxResultJornada = approvedGames.length > 0
    ? Math.max(...approvedGames.map((g) => g.syntheticJornada))
    : 0;
  const lastJornadaResults = approvedGames.filter((g) => g.syntheticJornada === maxResultJornada);

  const gamesPlayed = approvedGames.length;
  const totalPts = approvedGames.reduce((s, g) => s + (g.result?.home_score ?? 0) + (g.result?.away_score ?? 0), 0);
  const avgPts = gamesPlayed > 0 ? (totalPts / (2 * gamesPlayed)).toLocaleString("pt-PT", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : null;
  const maxJornada = games.length > 0 ? Math.max(...games.map((g) => g.syntheticJornada)) : 0;

  const tickerItems = approvedGames.map(
    (g) =>
      `Jornada ${g.syntheticJornada}: ${g.home_team} ${g.result!.home_score}–${g.result!.away_score} ${g.away_team}`
  );

  const nextFutureJornada = futureGames.length > 0
    ? Math.min(...futureGames.map((g) => g.syntheticJornada).filter(Boolean))
    : null;
  const nextJornadaGames = nextFutureJornada
    ? futureGames.filter((g) => g.syntheticJornada === nextFutureJornada)
    : [];

  const maxW = { maxWidth: "1200px", margin: "0 auto", padding: "0 20px", width: "100%" };

  return (
    <div>
      {/* ── TAÇA DA LIGA INATEL (competição à parte) — destaque no topo ── */}
      <section style={{ background: "#15110E", borderBottom: "3px solid #F97316" }}>
        <div style={{ ...maxW, padding: "14px 20px" }}>
          <Link
            href="/liga-inatel/taca"
            style={{ display: "flex", alignItems: "center", gap: 16, textDecoration: "none" }}
          >
            <svg width="44" height="44" viewBox="0 0 48 48" fill="none" aria-hidden style={{ flexShrink: 0 }}>
              <path d="M14 6h20v10a10 10 0 0 1-20 0V6Z" fill="#F97316" />
              <path d="M14 9H7v3a7 7 0 0 0 7 7M34 9h7v3a7 7 0 0 1-7 7" stroke="#F97316" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M24 26v7M17 41h14M19 33h10v8H19z" stroke="#F97316" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontFamily: "var(--font-bc-heavy, var(--font-barlow-condensed, sans-serif))", fontWeight: 800, fontSize: 24, letterSpacing: ".08em", textTransform: "uppercase", color: "#F6F2EC", lineHeight: 1 }}>
                Taça da Liga <span style={{ color: "#F97316" }}>INATEL</span>
              </p>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: "#B9AFA4" }}>
                Quadro, calendário e resultados — competição à parte da Liga
              </p>
            </div>
            <span style={{ fontFamily: "var(--font-ibm-mono, monospace)", fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", background: "#F97316", color: "#1A1612", padding: "8px 12px", borderRadius: 999, whiteSpace: "nowrap" }}>
              Ver quadro →
            </span>
          </Link>
        </div>
      </section>

      {/* ── HERO ── */}
      <CourtBg minHeight="340px">
        <div style={{ ...maxW, padding: "40px 20px" }}>
          <div className="liga-hero-grid">
            {/* Esquerda: título + stats */}
            <div>
              <p
                style={{
                  fontFamily: "var(--font-ibm-mono, monospace)",
                  fontSize: "11px",
                  fontWeight: 500,
                  letterSpacing: "0.12em",
                  textTransform: "uppercase",
                  color: "#F97316",
                  marginBottom: "12px",
                }}
              >
                LIGA INATEL · {season?.name ?? "ÉPOCA 2024/25"}
              </p>

              <h1
                style={{
                  fontFamily: "var(--font-bc-heavy, var(--font-barlow-condensed, sans-serif))",
                  fontWeight: 800,
                  fontSize: "clamp(40px, 10vw, 120px)",
                  lineHeight: 0.88,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  color: "#F6F2EC",
                  margin: "0 0 24px",
                  textWrap: "balance",
                }}
              >
                LIGA /
                <br />
                INATEL /{" "}
                <span style={{ color: "#F97316" }}>MASTERS</span>
              </h1>

              {/* Stats — 3 colunas em mobile */}
              <div className="liga-stats-row">
                {gamesPlayed > 0 ? (
                  <>
                    <Stat label="Jornada"         value={maxResultJornada > 0 ? `${maxResultJornada}/${maxJornada || "—"}` : "—"} />
                    <Stat label="Jogos disputados" value={String(gamesPlayed)} />
                    {avgPts && <Stat label="Pts / jogo" value={avgPts} />}
                  </>
                ) : (
                  <>
                    {nextGame && (
                      <Stat
                        label="Arranque"
                        value={`${fmtDay(nextGame.event_date).day} ${fmtDay(nextGame.event_date).mon}`}
                      />
                    )}
                    {maxJornada > 0 && <Stat label="Jornadas" value={String(maxJornada)} />}
                    {games.length > 0 && (
                      <Stat
                        label="Equipas"
                        value={String(
                          new Set([...games.map((g) => g.home_team), ...games.map((g) => g.away_team)]).size
                        )}
                      />
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Jogos de hoje (todos) ou, se não houver, o próximo jogo */}
            {todayAll.length > 0 ? (
              <TodayGamesCard games={todayAll} />
            ) : nextGame && (
              <div className="liga-next-card">
                <div
                  style={{
                    background: "#F97316",
                    padding: "8px 14px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <span
                    style={{
                      fontFamily: "var(--font-ibm-mono, monospace)",
                      fontSize: "10px",
                      fontWeight: 500,
                      letterSpacing: "0.1em",
                      color: "#15110E",
                      textTransform: "uppercase",
                      whiteSpace: "nowrap",
                    }}
                  >
                    PRÓXIMO JOGO{nextGame.syntheticJornada ? ` · J${nextGame.syntheticJornada}` : ""}
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                  <LiveBadge
                    date={nextGame.event_date}
                    time={nextGame.event_time}
                    disabled={nextGame.result_status === "approved"}
                    variant="dark"
                  />
                  <span
                    style={{
                      fontFamily: "var(--font-ibm-mono, monospace)",
                      fontSize: "10px",
                      fontWeight: 500,
                      letterSpacing: "0.06em",
                      color: "#7A3400",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {dayLabel(nextGame.event_date, todayStr, tomorrowStr)}
                    {nextGame.event_time ? ` · ${nextGame.event_time.slice(0, 5)}` : ""}
                  </span>
                  </span>
                </div>

                <div style={{ padding: "16px 14px 12px" }}>
                  {[{ name: nextGame.home_team }, { name: nextGame.away_team }].map((t, i) => (
                    <div
                      key={i}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: i === 0 ? "0 0 10px" : "10px 0 0",
                        borderBottom: i === 0 ? "1px solid rgba(249,115,22,.2)" : undefined,
                      }}
                    >
                      <TeamMono name={t.name} size={40} logoUrl={logoMap.get(t.name) ?? null} />
                      <span className="liga-next-team-name">
                        {t.name}
                      </span>
                      {i === 0 && (
                        <span
                          style={{
                            fontFamily: "var(--font-bc-heavy, var(--font-barlow-condensed, sans-serif))",
                            fontWeight: 800,
                            fontSize: "13px",
                            letterSpacing: "0.08em",
                            color: "#F97316",
                            flexShrink: 0,
                          }}
                        >
                          VS
                        </span>
                      )}
                    </div>
                  ))}

                  {nextGame.location && (
                    <p className="liga-card-location" style={{ marginTop: "10px" }}>
                      {nextGame.location}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </CourtBg>

      {/* ── TICKER ── */}
      <ScoreTicker items={tickerItems} />

      {/* ── CONVITE PARA INSTALAR (só mobile) ── */}
      <InstallBanner />

      {/* ── NOTÍCIAS ── */}
      <NoticiasSection noticias={noticias} />

      {/* ── ÚLTIMOS RESULTADOS ── */}
      {lastJornadaResults.length > 0 && (
        <section style={{ ...maxW, padding: "48px 20px 0" }}>
          <SectionTitle
            title="Últimos resultados"
            suffix={maxResultJornada > 0 ? `J${maxResultJornada}` : undefined}
            href="/liga-inatel/resultados"
            linkLabel="Ver todos →"
          />
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
              gap: "12px",
              marginTop: "16px",
            }}
          >
            {lastJornadaResults.map((g) => (
              <ScoreCard
                key={g.id}
                game={g}
                homeLogo={logoMap.get(g.home_team) ?? null}
                awayLogo={logoMap.get(g.away_team) ?? null}
              />
            ))}
          </div>
        </section>
      )}

      {/* ── CLASSIFICAÇÃO + PRÓXIMA JORNADA ── */}
      <section style={{ ...maxW, padding: "48px 20px" }}>
        <div className="liga-section-grid">
          {/* Classificação resumida */}
          <div>
            <SectionTitle
              title="Classificação"
              href="/liga-inatel/classificacao"
              linkLabel="Ver completa →"
            />
            <div
              style={{
                background: "#FFFDFA",
                borderRadius: "8px",
                boxShadow: "0 1px 0 rgba(26,22,18,.08), 0 8px 24px -12px rgba(26,22,18,.25)",
                overflow: "hidden",
                marginTop: "16px",
              }}
            >
              <SeriesStandingsTabs groups={standingsBySeries} limit={6} mini />
            </div>
          </div>

          {/* Próxima jornada */}
          {nextJornadaGames.length > 0 && (
            <div>
              <SectionTitle
                title="Próxima jornada"
                suffix={nextFutureJornada ? `J${nextFutureJornada}` : undefined}
                href="/liga-inatel/calendario"
                linkLabel="Calendário →"
              />
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "16px" }}>
                {nextJornadaGames.map((g) => {
                  const { day, mon } = fmtDay(g.event_date);
                  const label = dayLabel(g.event_date, todayStr, tomorrowStr);
                  const isSpecial = label === "HOJE" || label === "AMANHÃ";
                  return (
                    <div
                      key={g.id}
                      style={{
                        display: "flex",
                        gap: "12px",
                        alignItems: "stretch",
                        background: "#FFFDFA",
                        borderRadius: "8px",
                        boxShadow: "0 1px 0 rgba(26,22,18,.06), 0 4px 12px -6px rgba(26,22,18,.15)",
                        overflow: "hidden",
                      }}
                    >
                      {/* Bloco de data */}
                      <div
                        style={{
                          background: "#1A1612",
                          padding: "12px 14px",
                          textAlign: "center",
                          flexShrink: 0,
                          minWidth: "58px",
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "2px",
                        }}
                      >
                        {isSpecial ? (
                          <div
                            style={{
                              fontFamily: "var(--font-ibm-mono, monospace)",
                              fontSize: "9px",
                              fontWeight: 500,
                              letterSpacing: "0.1em",
                              textTransform: "uppercase",
                              color: "#F97316",
                              lineHeight: 1,
                            }}
                          >
                            {label}
                          </div>
                        ) : (
                          <>
                            <div
                              style={{
                                fontFamily: "var(--font-ibm-mono, monospace)",
                                fontSize: "9px",
                                fontWeight: 500,
                                letterSpacing: "0.1em",
                                textTransform: "uppercase",
                                color: "#F97316",
                                lineHeight: 1.3,
                              }}
                            >
                              {label.split(" ")[0]}
                            </div>
                            <div
                              style={{
                                fontFamily: "var(--font-bc-heavy, var(--font-barlow-condensed, sans-serif))",
                                fontWeight: 700,
                                fontSize: "28px",
                                color: "#F6F2EC",
                                lineHeight: 1,
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {day}
                            </div>
                          </>
                        )}
                        {g.event_time ? (
                          <div
                            style={{
                              fontFamily: "var(--font-ibm-mono, monospace)",
                              fontSize: "9px",
                              fontWeight: 500,
                              color: "#B9AFA4",
                              letterSpacing: "0.05em",
                              lineHeight: 1.3,
                            }}
                          >
                            {g.event_time.slice(0, 5)}
                          </div>
                        ) : (
                          !isSpecial && (
                            <div
                              style={{
                                fontFamily: "var(--font-ibm-mono, monospace)",
                                fontSize: "9px",
                                color: "#6F675F",
                                letterSpacing: "0.06em",
                                textTransform: "uppercase",
                              }}
                            >
                              {mon}
                            </div>
                          )
                        )}
                        <div style={{ marginTop: "4px" }}>
                          <LiveBadge
                            date={g.event_date}
                            time={g.event_time}
                            disabled={g.result_status === "approved"}
                          />
                        </div>
                      </div>

                      {/* Equipas + pavilhão */}
                      <div style={{ padding: "12px 12px 12px 0", flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontFamily: "var(--font-barlow-condensed, sans-serif)",
                            fontWeight: 600,
                            fontSize: "14px",
                            letterSpacing: "0.03em",
                            textTransform: "uppercase",
                            color: "#1A1612",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {g.home_team}
                        </div>
                        <div
                          style={{
                            fontFamily: "var(--font-barlow, sans-serif)",
                            fontSize: "12px",
                            color: "#6F675F",
                            marginTop: "2px",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          vs {g.away_team}
                        </div>
                        {g.location && (
                          <div className="liga-row-location">
                            {g.location}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Próximos jogos da Taça — desenho próprio para não confundir com a Liga */}
          {cupUpcoming.length > 0 && (
            <div>
              <SectionTitle
                title="Próximos jogos · Taça"
                href="/liga-inatel/taca"
                linkLabel="Quadro da Taça →"
              />
              <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "16px" }}>
                {cupUpcoming.slice(0, 5).map((g) => {
                  const { day, mon } = fmtDay(g.date);
                  const label = dayLabel(g.date, todayStr, tomorrowStr);
                  return (
                    <Link
                      key={g.id}
                      href="/liga-inatel/taca"
                      style={{
                        display: "block",
                        textDecoration: "none",
                        background: "linear-gradient(135deg, #1A1612 0%, #2A1F16 100%)",
                        border: "1px solid rgba(249,115,22,.55)",
                        borderLeft: "5px solid #F97316",
                        borderRadius: "8px",
                        padding: "12px 14px",
                        boxShadow: "0 6px 18px -8px rgba(249,115,22,.35)",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <span
                          style={{
                            fontFamily: "var(--font-ibm-mono, monospace)",
                            fontSize: "10px",
                            fontWeight: 700,
                            letterSpacing: "0.1em",
                            background: "#F97316",
                            color: "#1A1612",
                            padding: "3px 8px",
                            borderRadius: "999px",
                          }}
                        >
                          🏆 JOGO DA TAÇA
                        </span>
                        <span
                          style={{
                            fontFamily: "var(--font-ibm-mono, monospace)",
                            fontSize: "10px",
                            letterSpacing: "0.06em",
                            color: "#F6C9A0",
                            textTransform: "uppercase",
                          }}
                        >
                          {g.roundName.split(" · ")[0]}
                        </span>
                      </div>
                      <div
                        style={{
                          fontFamily: "var(--font-barlow-condensed, sans-serif)",
                          fontWeight: 700,
                          fontSize: "16px",
                          letterSpacing: "0.03em",
                          textTransform: "uppercase",
                          color: "#F6F2EC",
                          marginTop: "8px",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {g.home.name}
                      </div>
                      <div
                        style={{
                          fontFamily: "var(--font-barlow, sans-serif)",
                          fontSize: "13px",
                          color: "#B9AFA4",
                          marginTop: "2px",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        vs {g.away.name}
                      </div>
                      <div
                        style={{
                          fontFamily: "var(--font-ibm-mono, monospace)",
                          fontSize: "11px",
                          color: "#F97316",
                          marginTop: "8px",
                          letterSpacing: "0.04em",
                        }}
                      >
                        {label === "HOJE" || label === "AMANHÃ" ? label : `${day} ${mon}`.toUpperCase()}
                        {g.time ? ` · ${g.time}` : " · hora a definir"}
                        {g.venue ? ` · ${g.venue}` : ""}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div
        style={{
          fontFamily: "var(--font-ibm-mono, monospace)",
          fontSize: "10px",
          fontWeight: 500,
          letterSpacing: "0.1em",
          textTransform: "uppercase",
          color: "#B9AFA4",
          marginBottom: "4px",
        }}
      >
        {label}
      </div>
      <div className="liga-stat-value">{value}</div>
    </div>
  );
}

function SectionTitle({
  title,
  suffix,
  href,
  linkLabel,
}: {
  title: string;
  suffix?: string;
  href: string;
  linkLabel: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: "12px",
        paddingBottom: "10px",
        borderBottom: "3px solid #1A1612",
      }}
    >
      <span
        style={{
          fontFamily: "var(--font-bc-heavy, var(--font-barlow-condensed, sans-serif))",
          fontWeight: 800,
          fontSize: "clamp(22px, 4vw, 30px)",
          letterSpacing: "0.05em",
          textTransform: "uppercase",
          color: "#1A1612",
          lineHeight: 1,
        }}
      >
        {title}
        {suffix && (
          <span style={{ color: "#F97316", marginLeft: "8px" }}>· {suffix}</span>
        )}
      </span>
      <Link
        href={href}
        style={{
          fontFamily: "var(--font-barlow-condensed, sans-serif)",
          fontWeight: 600,
          fontSize: "13px",
          letterSpacing: "0.04em",
          color: "#C2530A",
          textDecoration: "none",
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        {linkLabel}
      </Link>
    </div>
  );
}
