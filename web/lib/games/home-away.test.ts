import { describe, it, expect } from "vitest";
import { isHomeFromDescription } from "./home-away";

describe("isHomeFromDescription", () => {
  it("lê is_home do JSON da descrição", () => {
    expect(isHomeFromDescription(JSON.stringify({ is_home: true }))).toBe(true);
    expect(isHomeFromDescription(JSON.stringify({ is_home: false, home_team: "X" }))).toBe(false);
  });
  it("devolve null sem informação ou com texto livre", () => {
    expect(isHomeFromDescription(null)).toBeNull();
    expect(isHomeFromDescription("Jogo de preparação")).toBeNull();
    expect(isHomeFromDescription(JSON.stringify({ home_team: "X" }))).toBeNull();
  });
});
