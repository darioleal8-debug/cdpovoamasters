import { describe, expect, it } from "vitest";
import { flushOutbox, isNetworkError, pendingPoints, type OutboxItem } from "./outbox";

function item(id: string, points = 0, home = true): OutboxItem {
  return {
    label: id,
    queuedAt: "2026-12-29T10:00:00.000Z",
    args: {
      p_game_session_id: "s1", p_event_type: "2pt_made", p_period: 1, p_clock_time_secs: 500,
      p_is_home_team: home, p_points_delta: points, p_game_clock: "08:20", p_client_id: id,
    },
  };
}

describe("isNetworkError", () => {
  it("reconhece as mensagens dos browsers sem rede", () => {
    expect(isNetworkError("TypeError: Failed to fetch")).toBe(true);
    expect(isNetworkError("Load failed")).toBe(true);
    expect(isNetworkError("NetworkError when attempting to fetch resource.")).toBe(true);
  });
  it("não confunde erros do servidor com falta de rede", () => {
    expect(isNetworkError("session_not_live")).toBe(false);
    expect(isNetworkError("permission_denied")).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });
});

describe("flushOutbox", () => {
  it("envia tudo pela ordem quando há rede", async () => {
    const sent: string[] = [];
    const out = await flushOutbox([item("a"), item("b"), item("c")], async (a) => {
      sent.push(a.p_client_id);
      return { error: null };
    });
    expect(sent).toEqual(["a", "b", "c"]);
    expect(out).toEqual({ remaining: [], saved: 3, rejected: [] });
  });

  it("para à primeira falha de rede e guarda o resto pela mesma ordem", async () => {
    const sent: string[] = [];
    const out = await flushOutbox([item("a"), item("b"), item("c")], async (a) => {
      sent.push(a.p_client_id);
      return a.p_client_id === "b" ? { error: { message: "TypeError: Failed to fetch" } } : { error: null };
    });
    expect(sent).toEqual(["a", "b"]);
    expect(out.saved).toBe(1);
    expect(out.remaining.map((i) => i.label)).toEqual(["b", "c"]);
  });

  it("trata uma exceção do fetch como falta de rede", async () => {
    const out = await flushOutbox([item("a")], async () => { throw new TypeError("Failed to fetch"); });
    expect(out.remaining).toHaveLength(1);
    expect(out.rejected).toHaveLength(0);
  });

  it("tira da fila uma jogada recusada pelo servidor e continua", async () => {
    const out = await flushOutbox([item("a"), item("b")], async (a) =>
      a.p_client_id === "a" ? { error: { message: "session_not_live" } } : { error: null });
    expect(out.remaining).toEqual([]);
    expect(out.saved).toBe(1);
    expect(out.rejected.map((r) => [r.item.label, r.message])).toEqual([["a", "session_not_live"]]);
  });
});

describe("pendingPoints", () => {
  it("soma os pontos por gravar de cada equipa", () => {
    expect(pendingPoints([item("a", 2), item("b", 3, false), item("c", 1)])).toEqual({ home: 3, away: 3 });
  });
});
