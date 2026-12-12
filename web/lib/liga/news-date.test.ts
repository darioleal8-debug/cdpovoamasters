import { describe, expect, it } from "vitest";
import { sortByGameDate } from "./news-date";

describe("sortByGameDate", () => {
  const games = new Map([
    ["antigo", { event_date: "2026-11-01", event_time: "21:00:00" }],
    ["cedo", { event_date: "2026-12-05", event_time: "15:00:00" }],
    ["tarde", { event_date: "2026-12-05", event_time: "21:00:00" }],
  ]);

  it("ordena e data pelo jogo, não pela publicação", () => {
    const out = sortByGameDate(
      [
        { game_id: "antigo", published_at: "2026-12-10T10:00:00+00:00" },
        { game_id: "cedo", published_at: "2026-12-09T10:00:00+00:00" },
        { game_id: null, published_at: "2026-11-20T10:00:00+00:00" },
        { game_id: "tarde", published_at: "2026-12-06T10:00:00+00:00" },
      ],
      games
    );
    expect(out.map((n) => n.game_id)).toEqual(["tarde", "cedo", null, "antigo"]);
    expect(out[0].display_date).toBe("2026-12-05");
    expect(out[2].display_date).toBe("2026-11-20T10:00:00+00:00");
  });
});
