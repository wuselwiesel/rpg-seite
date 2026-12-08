// Handlungsstränge als Graph wie bei Git: eine Zeile je Szene (oben die früheste), eine Spur je Strang.
// Gehört eine Szene zu mehreren Strängen, laufen deren Linien in einem Punkt zusammen. Folgeszenen ohne
// gemeinsamen Strang sind gestrichelt verbunden. Szenen ohne Strang stehen in einer eigenen Spur ganz links.
// Abzweigungen innerhalb einer Szene (scene_branches) sind Seitenäste in eigenen Zeilen darunter, ganz rechts.

export type GraphScene = { id: string; dateKey: number | null; createdAt: string; previousId: string | null; arcIds: string[]; twigs?: number };

export const ROW = 56; // Höhe einer Zeile
export const LANE = 22; // Abstand zweier Spuren
export const TWIG_ROW = 40; // Höhe der Zeile eines Seitenasts
const x = (lane: number) => lane * LANE + LANE / 2;

// Nach dem Tag in der Welt; ohne Tag direkt nach der vorherigen Szene, sonst nach dem, was bis dahin angelegt war
export function orderScenes<T extends GraphScene>(scenes: T[]): T[] {
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const dated = scenes.filter((s) => s.dateKey !== null).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const keyOf = (s: T, seen: Set<string>): number => {
    if (s.dateKey !== null) return s.dateKey;
    const previous = s.previousId ? byId.get(s.previousId) : undefined;
    if (previous && !seen.has(previous.id)) return keyOf(previous, seen.add(s.id));
    return dated.filter((d) => d.createdAt <= s.createdAt).at(-1)?.dateKey ?? -Infinity;
  };
  const keys = new Map(scenes.map((s) => [s.id, keyOf(s, new Set())]));
  return [...scenes].sort((a, b) => {
    const [ka, kb] = [keys.get(a.id)!, keys.get(b.id)!];
    return ka === kb ? a.createdAt.localeCompare(b.createdAt) : ka < kb ? -1 : 1;
  });
}

// Sanfter Übergang von einer Spur in eine andere
const bend = (x0: number, y0: number, x1: number, y1: number) => `C${x0} ${(y0 + y1) / 2} ${x1} ${(y0 + y1) / 2} ${x1} ${y1}`;

export type GraphNode = { x: number; y: number; arcIds: string[] };
export type GraphEdge = { d: string; arcId: string | null; dashed: boolean; from: string; to: string };
export type GraphTwig = { sceneId: string; index: number; x: number; y: number; d: string };

// scenes: schon geordnet
export function layoutGraph(scenes: GraphScene[]): { nodes: GraphNode[]; edges: GraphEdge[]; twigs: GraphTwig[]; width: number; height: number } {
  const tops: number[] = [];
  let height = 0;
  for (const s of scenes) {
    tops.push(height);
    height += ROW + (s.twigs ?? 0) * TWIG_ROW;
  }
  const rows = new Map<string, number[]>();
  scenes.forEach((s, i) => s.arcIds.forEach((a) => rows.set(a, [...(rows.get(a) ?? []), i])));

  // Spuren: Ist ein Strang zu Ende, bekommt der nächste seine Spur
  const first = scenes.some((s) => s.arcIds.length === 0) ? 1 : 0;
  const lanes = new Map<string, number>();
  const busyUntil: number[] = [];
  for (const [arcId, list] of [...rows].sort((a, b) => a[1][0] - b[1][0])) {
    let lane = busyUntil.findIndex((end) => end < list[0]);
    if (lane < 0) lane = busyUntil.length;
    busyUntil[lane] = list[list.length - 1];
    lanes.set(arcId, lane + first);
  }

  // Der Punkt einer Szene liegt in der linkesten ihrer Spuren
  const nodes = scenes.map((s, i) => ({ x: x(s.arcIds.length ? Math.min(...s.arcIds.map((a) => lanes.get(a)!)) : 0), y: tops[i] + ROW / 2, arcIds: s.arcIds }));

  const edges: GraphEdge[] = [];
  for (const [arcId, list] of rows) {
    const lane = x(lanes.get(arcId)!);
    for (let i = 1; i < list.length; i++) {
      const a = nodes[list[i - 1]];
      const b = nodes[list[i]];
      const d = `M${a.x} ${a.y}${bend(a.x, a.y, lane, a.y + ROW / 2)}V${b.y - ROW / 2}${bend(lane, b.y - ROW / 2, b.x, b.y)}`;
      edges.push({ d, arcId, dashed: false, from: scenes[list[i - 1]].id, to: scenes[list[i]].id });
    }
  }

  const index = new Map(scenes.map((s, i) => [s.id, i]));
  scenes.forEach((s, i) => {
    const p = s.previousId ? index.get(s.previousId) : undefined;
    if (p === undefined || p >= i || scenes[p].arcIds.some((a) => s.arcIds.includes(a))) return;
    const a = nodes[p];
    const b = nodes[i];
    const d = `M${a.x} ${a.y}${bend(a.x, a.y, b.x, a.y + ROW)}V${b.y}`;
    edges.push({ d, arcId: s.arcIds[0] ?? null, dashed: true, from: scenes[p].id, to: s.id });
  });

  // Seitenäste: unter ihrer Szene aus deren Spur nach rechts in eine eigene Spalte
  const used = Math.max(first, busyUntil.length + first);
  const twigs = scenes.flatMap((s, i) =>
    Array.from({ length: s.twigs ?? 0 }, (_, index) => {
      const n = nodes[i];
      const ty = tops[i] + ROW + index * TWIG_ROW + TWIG_ROW / 2;
      const d = `M${n.x} ${n.y}V${ty - 12}Q${n.x} ${ty} ${n.x + 12} ${ty}H${x(used)}`;
      return { sceneId: s.id, index, x: x(used), y: ty, d };
    }),
  );
  return { nodes, edges, twigs, width: (used + (twigs.length ? 1 : 0)) * LANE, height };
}
