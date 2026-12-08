"use client";

import { useState } from "react";
import Link from "next/link";
import { layoutGraph, ROW, TWIG_ROW, type GraphScene } from "@/lib/arc-graph";

export type ArcInfo = { id: string; name: string; color: string; count: number };
export type TwigInfo = { id: string; name: string; color: string; count: number };
export type SceneInfo = GraphScene & { title: string; dateText: string | null; branches: TwigInfo[] };

// Punkt einer Szene; bei mehreren Strängen in gleich große Farbstücke geteilt
function Dot({ x, y, colors }: { x: number; y: number; colors: string[] }) {
  if (colors.length === 0) return <circle cx={x} cy={y} r={5} fill="var(--surface)" stroke="var(--muted)" strokeWidth={2} />;
  if (colors.length === 1) return <circle cx={x} cy={y} r={6} fill={colors[0]} stroke="var(--surface)" strokeWidth={2} />;
  const r = 8;
  const point = (i: number) => {
    const a = (i / colors.length) * 2 * Math.PI - Math.PI / 2;
    return `${x + r * Math.cos(a)} ${y + r * Math.sin(a)}`;
  };
  return (
    <g>
      <circle cx={x} cy={y} r={r + 1.5} fill="var(--surface)" />
      {colors.map((color, i) => (
        <path key={color + i} d={`M${x} ${y}L${point(i)}A${r} ${r} 0 0 1 ${point(i + 1)}Z`} fill={color} />
      ))}
    </g>
  );
}

// Handlungsstränge als Graph: Tipp auf einen Strang hebt ihn hervor, Tipp auf eine Szene oder einen Seitenast öffnet sie
export function ArcGraphView({ arcs, scenes }: { arcs: ArcInfo[]; scenes: SceneInfo[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const graph = layoutGraph(scenes.map((s) => ({ ...s, twigs: s.branches.length })));
  const sceneById = new Map(scenes.map((s) => [s.id, s]));
  const arcById = new Map(arcs.map((a) => [a.id, a]));
  const colorOf = (id: string | null) => (id ? (arcById.get(id)?.color ?? "var(--muted)") : "var(--muted)");
  const hasDashed = graph.edges.some((e) => e.dashed);
  const inPicked = (arcIds: string[]) => !picked || arcIds.includes(picked);

  return (
    <>
      <div role="group" aria-label="Strang hervorheben" className="mb-3 flex flex-wrap gap-2">
        {arcs.map((a) => (
          <button
            key={a.id}
            type="button"
            aria-pressed={picked === a.id}
            onClick={() => setPicked(picked === a.id ? null : a.id)}
            className={`flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm transition ${picked === a.id ? "border-fg bg-surface-2 text-fg" : "border-line bg-surface text-fg-soft hover:text-fg"}`}
          >
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: a.color }} />
            {a.name}
            <span className="text-muted tabular-nums">{a.count}</span>
          </button>
        ))}
      </div>

      <p className="mb-2 text-xs text-muted">
        Oben fängt die Geschichte an.{hasDashed && " Gestrichelt: Folgeszene."}
        {graph.twigs.length > 0 && " Seitenast: Strang innerhalb einer Szene."}
      </p>

      <div className="relative rounded-xl border border-line bg-surface py-1">
        <svg aria-hidden="true" width={graph.width} height={graph.height} viewBox={`0 0 ${graph.width} ${graph.height}`} className="pointer-events-none absolute left-2 top-1 z-10 overflow-visible">
          {/* Seitenäste zuerst, damit die Linien der Stränge darüber liegen */}
          {graph.twigs.map((t) => {
            const s = sceneById.get(t.sceneId)!;
            const branch = s.branches[t.index];
            return (
              <g key={branch.id} opacity={inPicked(s.arcIds) ? 1 : 0.2}>
                <path d={t.d} fill="none" stroke={branch.color} strokeWidth={2} strokeLinecap="round" />
                <rect x={t.x - 4.5} y={t.y - 4.5} width={9} height={9} rx={2} fill={branch.color} />
              </g>
            );
          })}
          {graph.edges.map((e) => (
            <path
              key={`${e.arcId}-${e.from}-${e.to}`}
              d={e.d}
              fill="none"
              stroke={colorOf(e.arcId)}
              strokeWidth={e.dashed ? 2 : 3}
              strokeDasharray={e.dashed ? "2 5" : undefined}
              strokeLinecap="round"
              opacity={!picked || e.arcId === picked ? 1 : 0.15}
            />
          ))}
          {graph.nodes.map((n, i) => (
            <g key={scenes[i].id} opacity={inPicked(n.arcIds) ? 1 : 0.25}>
              <Dot x={n.x} y={n.y} colors={n.arcIds.map(colorOf)} />
            </g>
          ))}
        </svg>
        <ol>
          {scenes.map((s) => {
            const names = s.arcIds.map((id) => arcById.get(id)?.name).filter(Boolean);
            return (
              <li key={s.id} className={inPicked(s.arcIds) ? "" : "opacity-35"}>
                <Link
                  href={`/story/${s.id}`}
                  style={{ height: ROW, paddingLeft: graph.width + 20 }}
                  className="flex min-w-0 flex-col justify-center pr-3 transition hover:bg-surface-2"
                >
                  <span className="truncate font-serif text-base leading-snug text-fg">{s.title}</span>
                  <span className="truncate text-xs text-muted">{[s.dateText ?? "ohne Tag", names.join(", ") || "ohne Strang"].join(" · ")}</span>
                </Link>
                {s.branches.map((b) => (
                  <Link
                    key={b.id}
                    href={`/story/${s.id}?strang=${b.id}`}
                    style={{ height: TWIG_ROW, paddingLeft: graph.width + 20 }}
                    className="flex min-w-0 items-center gap-2 pr-3 text-sm transition hover:bg-surface-2"
                  >
                    <span className="truncate text-fg-soft">{b.name}</span>
                    <span className="shrink-0 text-xs text-muted">{b.count === 1 ? "1 Beitrag" : `${b.count} Beiträge`}</span>
                  </Link>
                ))}
              </li>
            );
          })}
        </ol>
      </div>
    </>
  );
}
