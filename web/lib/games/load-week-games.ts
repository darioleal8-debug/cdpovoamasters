import { leagueTeamNameForClub } from "@/lib/auth/club";
import { pickWeekGames, type WeekGame } from "./week-games";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };

/** Jogos a mostrar no Dashboard: todos os da semana do próximo jogo (a partir de hoje). */
export async function loadWeekGames(
  db: Db,
  { clubId, seasonId, today }: { clubId: string | null; seasonId?: string | null; today: string },
): Promise<WeekGame[]> {
  const cols = "id,title,opponent,competition,event_date,event_time,location,description";

  let ownQuery = db.from("events").select(cols)
    .eq("type", "jogo").eq("is_club_game", true)
    .is("deleted_at", null).gte("event_date", today);
  if (seasonId) ownQuery = ownQuery.eq("season_id", seasonId);
  else if (clubId) ownQuery = ownQuery.eq("club_id", clubId);

  const [ownRes, teamName] = await Promise.all([
    ownQuery.order("event_date", { ascending: true }).limit(20),
    clubId ? leagueTeamNameForClub(db, clubId) : Promise.resolve(null),
  ]);

  let shared: WeekGame[] = [];
  if (teamName) {
    const { data } = await db.from("events").select(cols)
      .is("club_id", null).eq("type", "jogo").in("competition", ["Liga", "Taça"])
      .is("deleted_at", null).not("description", "is", null)
      .gte("event_date", today)
      .order("event_date", { ascending: true });
    shared = (data ?? []) as WeekGame[];
  }

  return pickWeekGames((ownRes.data ?? []) as WeekGame[], shared, teamName);
}
