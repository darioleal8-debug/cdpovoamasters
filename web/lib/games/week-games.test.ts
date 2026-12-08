import { describe, it, expect } from "vitest";
import { pickWeekGames, weekStart, type WeekGame } from "./week-games";

const game = (id: string, event_date: string, event_time = "21:00:00", home?: string): WeekGame => ({
  id, title: id, opponent: null, competition: "Liga", event_date, event_time, location: null,
  description: home ? JSON.stringify({ home_team: home, away_team: "Outra" }) : null,
});
const ids = (g: WeekGame[]) => g.map((x) => x.id);

describe("weekStart", () => {
  it("a semana vai de segunda a domingo", () => {
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
    expect(weekStart("2026-12-13")).toBe("2026-12-07");
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
  });
});

describe("pickWeekGames", () => {
  it("devolve os dois jogos da mesma semana, sem o da semana seguinte", () => {
    const own = [game("a", "2026-12-09"), game("b", "2026-12-11"), game("c", "2026-12-17")];
    expect(ids(pickWeekGames(own, [], null))).toEqual(["a", "b"]);
  });

  it("junta um jogo partilhado (Taça) da equipa e ignora os de outras", () => {
    const shared = [game("taca", "2026-12-12", "18:00:00", "CD Póvoa"), game("x", "2026-12-10", "21:00:00", "Barca BC")];
    expect(ids(pickWeekGames([game("a", "2026-12-09")], shared, "CD Póvoa"))).toEqual(["a", "taca"]);
  });

  it("não duplica o mesmo jogo (mesma data e hora)", () => {
    const shared = [game("liga", "2026-12-09", "21:00:00", "CD Póvoa")];
    expect(ids(pickWeekGames([game("a", "2026-12-09")], shared, "CD Póvoa"))).toEqual(["a"]);
  });

  it("sem jogos devolve lista vazia", () => {
    expect(pickWeekGames([], [], "CD Póvoa")).toEqual([]);
  });
});
