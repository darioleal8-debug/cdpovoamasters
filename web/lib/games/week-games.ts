export interface WeekGame {
  id: string; title: string; opponent: string | null; competition: string | null;
  event_date: string; event_time: string | null; location: string | null;
  description: string | null;
}

/** Segunda-feira (YYYY-MM-DD) da semana de uma data civil. */
export function weekStart(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * Junta os jogos do clube aos partilhados da Liga/Taça da sua equipa e devolve todos os da
 * semana (segunda a domingo) do próximo jogo. Em empate de data/hora prevalece o do clube.
 */
export function pickWeekGames(own: WeekGame[], shared: WeekGame[], teamName: string | null): WeekGame[] {
  const key = (g: WeekGame) => `${g.event_date}|${(g.event_time ?? "").slice(0, 5)}`;
  const byKey = new Map<string, WeekGame>();
  for (const g of own) byKey.set(key(g), g);

  for (const ev of teamName ? shared : []) {
    let home: string | undefined, away: string | undefined;
    try {
      const meta = JSON.parse(ev.description ?? "") as { home_team?: string; away_team?: string };
      home = meta.home_team; away = meta.away_team;
    } catch { continue; }
    if (home !== teamName && away !== teamName) continue;
    if (!byKey.has(key(ev))) {
      byKey.set(key(ev), { ...ev, opponent: (home === teamName ? away : home) ?? ev.opponent });
    }
  }

  const games = [...byKey.values()].sort((a, b) => key(a).localeCompare(key(b)));
  if (games.length === 0) return [];
  const week = weekStart(games[0].event_date);
  return games.filter((g) => weekStart(g.event_date) === week);
}
