import { createUnscopedAdminClient } from "@/lib/supabase/server";

/**
 * Data a mostrar numa notícia da Liga INATEL: a do jogo. Notícias sem jogo
 * associado (ex.: comunicados manuais) usam a data de publicação.
 */
export type DatedNews<T> = T & { display_date: string | null };

type NewsRef = { game_id: string | null; published_at: string | null };
type GameDate = { event_date: string | null; event_time: string | null };

/** Acrescenta `display_date` e ordena da notícia mais recente para a mais antiga (por data de jogo). */
export function sortByGameDate<T extends NewsRef>(news: T[], games: Map<string, GameDate>): DatedNews<T>[] {
  return news
    .map((n) => {
      const game = n.game_id ? games.get(n.game_id) : undefined;
      const date = game?.event_date ?? null;
      return {
        item: { ...n, display_date: date ?? n.published_at },
        key: date ? `${date}T${game?.event_time ?? "00:00"}` : (n.published_at ?? ""),
      };
    })
    .sort((a, b) =>
      b.key.localeCompare(a.key) || (b.item.published_at ?? "").localeCompare(a.item.published_at ?? "")
    )
    .map((x) => x.item);
}

/** Lê as datas dos jogos (no servidor) e devolve as notícias datadas e ordenadas. */
export async function withGameDates<T extends NewsRef>(news: T[]): Promise<DatedNews<T>[]> {
  const ids = [...new Set(news.map((n) => n.game_id).filter((id): id is string => !!id))];
  const games = new Map<string, GameDate>();
  if (ids.length) {
    const db = await createUnscopedAdminClient();
    const { data, error } = await db.from("events").select("id, event_date, event_time").in("id", ids);
    if (error) console.error("[news-date] datas dos jogos indisponíveis", error.message);
    for (const e of data ?? []) games.set(e.id as string, e as GameDate);
  }
  return sortByGameDate(news, games);
}
