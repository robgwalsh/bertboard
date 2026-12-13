import { describe, expect, it } from "vitest";
import { GAMES } from "../games/catalogue";
import { STUDIES, TRICKS } from "./catalogue";

describe("the tricks catalogue", () => {
  it("names each trick once, with its games, its limit and its sources", () => {
    const ids = TRICKS.map((trick) => trick.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const trick of TRICKS) {
      expect(trick.games.length, trick.id).toBeGreaterThan(0);
      expect(trick.how.length, trick.id).toBeGreaterThan(0);
      expect(trick.references.length, trick.id).toBeGreaterThan(0);
      for (const reference of trick.references) {
        expect(reference.url, trick.id).toMatch(/^https:\/\//);
      }
    }
  });

  it("gives each case study a short summary and its sources", () => {
    for (const study of STUDIES) {
      expect(study.summary.length, study.id).toBeLessThanOrEqual(140);
      expect(study.references.length, study.id).toBeGreaterThan(0);
    }
  });

  it("studies games that are here, and maps the whole picture", () => {
    for (const study of STUDIES) {
      expect(GAMES.map((game) => game.id)).toContain(study.game);
      let line = 0;
      for (const band of study.frame) {
        expect(band.from, `${study.id}: ${band.label}`).toBe(line);
        line = band.to;
      }
      expect(line, study.id).toBe(240);
    }
  });
});
