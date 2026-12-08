import { describe, expect, it } from "vitest";
import { LANE, layoutGraph, orderScenes, ROW, TWIG_ROW, type GraphScene } from "./arc-graph";

const scene = (id: string, patch: Partial<GraphScene> = {}): GraphScene => ({ id, dateKey: null, createdAt: "2026-01-01", previousId: null, arcIds: [], ...patch });
const ids = (list: GraphScene[]) => list.map((s) => s.id);
const lane = (px: number) => (px - LANE / 2) / LANE;

describe("orderScenes", () => {
  it("ordnet nach dem Tag in der Welt, nicht nach dem Anlegen", () => {
    expect(ids(orderScenes([scene("spaeter", { dateKey: 20, createdAt: "2026-01-01" }), scene("frueher", { dateKey: 10, createdAt: "2026-02-01" })]))).toEqual(["frueher", "spaeter"]);
  });
  it("setzt Szenen ohne Tag hinter ihre vorherige oder das bis dahin Angelegte", () => {
    const list = [
      scene("anfang", { createdAt: "2026-01-01" }),
      scene("eins", { dateKey: 10, createdAt: "2026-01-02" }),
      scene("lose", { createdAt: "2026-01-03" }),
      scene("zwei", { dateKey: 20, createdAt: "2026-01-04" }),
      scene("folge", { previousId: "eins", createdAt: "2026-01-05" }),
    ];
    expect(ids(orderScenes(list))).toEqual(["anfang", "eins", "lose", "folge", "zwei"]);
  });
  it("hängt sich nicht an Verweisen im Kreis auf", () => {
    expect(orderScenes([scene("a", { previousId: "b" }), scene("b", { previousId: "a" })])).toHaveLength(2);
  });
});

describe("layoutGraph", () => {
  it("führt Stränge in einer gemeinsamen Szene zusammen", () => {
    const graph = layoutGraph([scene("1", { arcIds: ["a"] }), scene("2", { arcIds: ["b"] }), scene("3", { arcIds: ["a", "b"] })]);
    expect(graph.nodes.map((n) => lane(n.x))).toEqual([0, 1, 0]);
    expect(graph.edges.map((e) => [e.arcId, e.from, e.to])).toEqual([["a", "1", "3"], ["b", "2", "3"]]);
    expect(graph.width).toBe(2 * LANE);
  });
  it("gibt die Spur eines beendeten Strangs weiter", () => {
    const graph = layoutGraph([scene("1", { arcIds: ["a"] }), scene("2", { arcIds: ["b"] }), scene("3", { arcIds: ["c"] })]);
    expect(graph.nodes.map((n) => lane(n.x))).toEqual([0, 0, 0]);
  });
  it("stellt Szenen ohne Strang links und verbindet Folgeszenen gestrichelt", () => {
    const graph = layoutGraph([scene("1"), scene("2", { arcIds: ["a"], previousId: "1" }), scene("3", { arcIds: ["a"], previousId: "2" })]);
    expect(graph.nodes.map((n) => lane(n.x))).toEqual([0, 1, 1]);
    expect(graph.edges.filter((e) => e.dashed).map((e) => [e.from, e.to])).toEqual([["1", "2"]]);
  });
  it("hängt Seitenäste unter ihre Szene und schiebt die nächste nach unten", () => {
    const graph = layoutGraph([scene("1", { arcIds: ["a"], twigs: 2 }), scene("2", { arcIds: ["a"] })]);
    expect(graph.twigs.map((t) => [t.sceneId, t.index, lane(t.x), t.y])).toEqual([["1", 0, 1, ROW + TWIG_ROW / 2], ["1", 1, 1, ROW + TWIG_ROW * 1.5]]);
    expect(graph.nodes[1].y).toBe(ROW + 2 * TWIG_ROW + ROW / 2);
    expect(graph.height).toBe(2 * ROW + 2 * TWIG_ROW);
    expect(graph.width).toBe(2 * LANE);
  });
});
