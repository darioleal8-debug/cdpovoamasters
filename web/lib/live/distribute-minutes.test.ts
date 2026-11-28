import { describe, expect, it } from "vitest";
import { countActions, distributeMissingSecs, type MinutesParticipant } from "./distribute-minutes";

const D = 480; // 8 min
const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
const mk = (rows: [string, number, number][]): MinutesParticipant[] =>
  rows.map(([id, trackedSecs, actions]) => ({ id, trackedSecs, actions }));

describe("distributeMissingSecs", () => {
  it("clock never used: splits 5 x 8 min by actions, nobody above 8 min, total exact", () => {
    const ps = mk([["a", 0, 12], ["b", 0, 8], ["c", 0, 6], ["d", 0, 4], ["e", 0, 2], ["f", 0, 1], ["g", 0, 0]]);
    const out = distributeMissingSecs({ durationSecs: D, participants: ps });
    expect(sum(out)).toBe(5 * D);
    for (const v of out.values()) expect(v).toBeLessThanOrEqual(D);
    expect(out.get("a")!).toBe(D); // most active players hit the 8:00 cap
    expect(out.get("c")!).toBeGreaterThan(out.get("e")!);
    expect(out.get("e")!).toBeGreaterThan(out.get("g")!);
    expect(out.get("g")!).toBeGreaterThan(0); // on court, no actions → still gets time
  });

  it("exactly five participants: everyone plays the full period", () => {
    const out = distributeMissingSecs({ durationSecs: D, participants: mk([["a", 0, 9], ["b", 0, 1], ["c", 0, 0], ["d", 0, 3], ["e", 0, 2]]) });
    for (const v of out.values()) expect(v).toBe(D);
  });

  it("completed period adds nothing", () => {
    const out = distributeMissingSecs({ durationSecs: D, participants: mk([["a", D, 3], ["b", D, 3], ["c", D, 3], ["d", D, 3], ["e", D, 3], ["f", 0, 0]]) });
    expect(sum(out)).toBe(0);
  });

  it("partially used clock: never reduces tracked time and fills only the gap", () => {
    // 3 min tracked for the starting five, bench player f has none
    const ps = mk([["a", 180, 5], ["b", 180, 5], ["c", 180, 5], ["d", 180, 5], ["e", 180, 5], ["f", 0, 5]]);
    const out = distributeMissingSecs({ durationSecs: D, participants: ps });
    expect(sum(out)).toBe(5 * D - 5 * 180);
    for (const p of ps) expect(p.trackedSecs + out.get(p.id)!).toBeLessThanOrEqual(D);
  });

  it("fewer than five participants: total is n x period", () => {
    const out = distributeMissingSecs({ durationSecs: D, participants: mk([["a", 0, 4], ["b", 0, 2], ["c", 0, 1]]) });
    expect(sum(out)).toBe(3 * D);
  });

  it("is deterministic", () => {
    const ps = mk([["a", 0, 7], ["b", 0, 7], ["c", 0, 3], ["d", 0, 3], ["e", 0, 1], ["f", 0, 1], ["g", 0, 0]]);
    expect([...distributeMissingSecs({ durationSecs: D, participants: ps })]).toEqual([...distributeMissingSecs({ durationSecs: D, participants: ps })]);
  });
});

describe("countActions", () => {
  it("counts own actions and assists, ignores game management and the opponent", () => {
    const m = countActions([
      { period: 1, event_type: "2pt_made", player_id: "a", secondary_player_id: "b", is_home_team: true },
      { period: 1, event_type: "rebound_def", player_id: "b", is_home_team: true },
      { period: 1, event_type: "substitution_in", player_id: "c", is_home_team: true },
      { period: 1, event_type: "3pt_made", player_id: null, is_home_team: false },
      { period: 2, event_type: "steal", player_id: "a", is_home_team: true },
    ], 1);
    expect(m.get("a")).toBe(1);
    expect(m.get("b")).toBe(2);
    expect(m.has("c")).toBe(false);
  });
});
