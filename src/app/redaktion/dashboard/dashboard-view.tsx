"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown } from "lucide-react";
import {
  alleKonten,
  anwesenheit,
  bestandsliste,
  datumDe,
  kennzahlen,
  mitglieder,
  standardAuswahl,
  trichter,
  verlauf,
  wachstumskurve,
  weltliste,
  type Abschnitt,
  type Auswahl,
  type Anwesenheit,
  type DashboardDaten,
  type Punkt,
  type Zeitraum,
} from "@/lib/admin-dashboard";

const card = "rounded-2xl border border-line bg-surface p-4";
const SERIEN = [
  { key: "szenen", label: "Szenen", color: "var(--accent-strong)" },
  { key: "charchat", label: "Charakter-Chats", color: "var(--accent)" },
  { key: "redchat", label: "Redaktions-Chat", color: "var(--chip)" },
  { key: "beitraege", label: "Beiträge und Kommentare", color: "var(--fg-soft)" },
  { key: "wiki", label: "Wiki", color: "color-mix(in srgb, var(--accent-strong) 40%, var(--surface))" },
] as const;

const tagKurz = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}.`;
const tagLang = (t: string) => datumDe(t, "");

// Breite eines Kastens, damit Diagramme und Beschriftungen mitwachsen und schrumpfen
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setW(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

type Tip = { x: number; y: number; text: string } | null;

// Hinweis am Zeiger (am Handy beim Antippen), im Kasten gehalten
function useTip() {
  const [tip, setTip] = useState<Tip>(null);
  const show = (e: ReactPointerEvent, text: string) => {
    const box = (e.currentTarget as HTMLElement).closest("[data-tipbox]")?.getBoundingClientRect();
    if (box) setTip({ x: e.clientX - box.left, y: e.clientY - box.top, text });
  };
  return { tip, show, hide: () => setTip(null) };
}

function TipBubble({ tip, width }: { tip: Tip; width: number }) {
  if (!tip) return null;
  return (
    <div
      className="pointer-events-none absolute z-10 whitespace-pre rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs leading-5 text-fg shadow-lg"
      style={{ left: Math.max(0, Math.min(tip.x + 12, width - 150)), top: Math.max(0, tip.y - 70) }}
    >
      {tip.text}
    </div>
  );
}

function Segment<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div role="group" aria-label={label} className="inline-flex overflow-hidden rounded-xl border border-line">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`px-3 py-2 text-sm transition ${value === o.value ? "bg-surface-2 font-medium text-fg" : "text-muted hover:text-fg"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint: string }) {
  return (
    <div className={card}>
      <p className="font-serif text-3xl text-fg lining-nums tabular-nums">{value}</p>
      <p className="text-sm text-fg-soft">{label}</p>
      <p className="mt-0.5 text-xs text-muted">{hint}</p>
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className={card}>
      <h2 className="font-serif text-xl text-fg">{title}</h2>
      {sub && <p className="mb-3 mt-0.5 text-xs text-muted">{sub}</p>}
      {!sub && <div className="mb-3" />}
      {children}
    </section>
  );
}

// Eine Zeile je Person, ein Kästchen je Tag oder Woche
function Gitter({ rows }: { rows: Anwesenheit[] }) {
  const [ref, width] = useWidth();
  const { tip, show, hide } = useTip();
  const personen = useMemo(() => {
    const je = new Map<string, Anwesenheit[]>();
    rows.forEach((r) => je.set(r.id, [...(je.get(r.id) ?? []), r]));
    return [...je.values()]
      .map((z) => ({ konto: z[0].konto, z, tage: z.reduce((s, r) => s + r.tage, 0), texte: z.reduce((s, r) => s + r.texte, 0) }))
      .sort((a, b) => b.tage - a.tage || b.texte - a.texte);
  }, [rows]);
  const aktiv = personen.filter((p) => p.tage > 0);
  const still = personen.length - aktiv.length;
  const stufe = (r: Anwesenheit) => (r.woche ? (r.tage >= 4 ? 1 : r.tage >= 2 ? 0.65 : 0.35) : r.texte >= 16 ? 1 : r.texte >= 4 ? 0.65 : 0.35);
  if (!aktiv.length) return <p className="text-sm text-muted">In diesem Zeitraum war niemand da.</p>;
  return (
    <div ref={ref} data-tipbox className="relative flex flex-col gap-1">
      {aktiv.map((p) => (
        <div key={p.z[0].id} className="grid grid-cols-[78px_minmax(0,1fr)_2em] items-center gap-1.5 sm:grid-cols-[130px_minmax(0,1fr)_2.5em] sm:gap-2">
          <span className="truncate text-xs text-fg" title={p.konto}>
            {p.konto}
          </span>
          <span className="flex gap-px sm:gap-0.5">
            {p.z.map((r) => {
              const info = `${p.konto}\n${r.woche ? "Woche ab " : ""}${tagLang(r.start)}\n${r.texte} Texte${r.minuten ? `\netwa ${r.minuten} Min. da` : ""}${r.woche ? `\n${r.tage} aktive Tage` : ""}`;
              return (
                <span
                  key={r.start}
                  onPointerMove={(e) => show(e, info)}
                  onPointerDown={(e) => show(e, info)}
                  onPointerLeave={hide}
                  className="relative block h-[18px] min-w-0 flex-1 overflow-hidden rounded-[2px]"
                  style={r.texte > 0 ? undefined : r.minuten > 0 ? { border: "1.5px solid var(--accent-strong)" } : { background: "var(--surface-2)" }}
                >
                  {r.texte > 0 && <i className="absolute inset-0 block" style={{ background: "var(--accent-strong)", opacity: stufe(r) }} />}
                </span>
              );
            })}
          </span>
          <span className="text-right text-xs text-muted tabular-nums">{p.tage}</span>
        </div>
      ))}
      <p className="mt-1 text-xs text-muted">
        {tagKurz(rows[0].start)} bis heute{still ? ` · ${still} ohne Aktivität in diesem Zeitraum` : ""}
      </p>
      <TipBubble tip={tip} width={width} />
    </div>
  );
}

function Saeulen({ rows, serien, label }: { rows: Abschnitt[]; serien: { key: keyof Abschnitt; label: string; color: string }[]; label: string }) {
  const [ref, w] = useWidth();
  const { tip, show, hide } = useTip();
  const breite = Math.max(240, w);
  const hoehe = 180;
  const links = 34;
  const unten = 20;
  const max = Math.max(1, ...rows.map((r) => serien.reduce((s, x) => s + (r[x.key] as number), 0)));
  const ticks = Array.from(new Set([0, 1, 2, 3, 4].map((i) => Math.round((max * i) / 4)))).filter((v) => v >= 0);
  const top = Math.max(...ticks, max);
  const y = (v: number) => hoehe - unten - (v / top) * (hoehe - unten - 8);
  const schritt = (breite - links) / rows.length;
  const balken = schritt * 0.8;
  const jede = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor((breite - links) / 52))));
  return (
    <div ref={ref} data-tipbox className="relative">
      {w > 0 && (
        <svg width={breite} height={hoehe} role="img" aria-label={label} className="block overflow-visible">
          {ticks.map((v) => (
            <g key={v}>
              <line x1={links} x2={breite} y1={y(v)} y2={y(v)} stroke="var(--line)" />
              <text x={links - 6} y={y(v) + 4} textAnchor="end" className="fill-[var(--muted)] text-[11px]">
                {v}
              </text>
            </g>
          ))}
          {rows.map((r, i) => {
            let boden = 0;
            const x = links + i * schritt + (schritt - balken) / 2;
            return (
              <g key={r.start}>
                {serien.map((s) => {
                  const v = r[s.key] as number;
                  if (!v) return null;
                  const oben = y(boden + v);
                  const h = Math.max(1, y(boden) - oben - (serien.length > 1 ? 1 : 0));
                  boden += v;
                  return <rect key={s.key} x={x} y={oben} width={balken} height={h} rx={Math.min(2, balken / 3)} fill={s.color} />;
                })}
                {(rows.length - 1 - i) % jede === 0 && (
                  <text x={Math.min(breite - 18, x + balken / 2)} y={hoehe - 4} textAnchor="middle" className="fill-[var(--muted)] text-[11px]">
                    {tagKurz(r.start)}
                  </text>
                )}
              </g>
            );
          })}
          {rows.map((r, i) => {
            const info = `${r.woche ? "Woche ab " : ""}${tagLang(r.start)}\n${serien.map((s) => `${s.label}: ${r[s.key]}`).join("\n")}`;
            return (
              <rect
                key={`h${r.start}`}
                x={links + i * schritt}
                y={0}
                width={schritt}
                height={hoehe - unten}
                fill="transparent"
                onPointerMove={(e) => show(e, info)}
                onPointerDown={(e) => show(e, info)}
                onPointerLeave={hide}
              />
            );
          })}
        </svg>
      )}
      <TipBubble tip={tip} width={breite} />
    </div>
  );
}

function Linie({ punkte, titel }: { punkte: Punkt[]; titel: string }) {
  const [ref, w] = useWidth();
  const breite = Math.max(160, w);
  const hoehe = 120;
  if (!punkte.length) return <p className="text-sm text-muted">Noch nichts.</p>;
  const t0 = Date.parse(punkte[0].tag);
  const t1 = Math.max(Date.parse(punkte[punkte.length - 1].tag), t0 + 1);
  const innen = breite - 34;
  const x = (t: string) => ((Date.parse(t) - t0) / (t1 - t0)) * innen;
  const maxS = Math.max(1, ...punkte.map((p) => p.summe));
  const y = (v: number) => hoehe - 18 - (v / maxS) * (hoehe - 32);
  const stufen = punkte.map((p, i) => (i === 0 ? `M${x(p.tag)},${y(p.summe)}` : `H${x(p.tag)}V${y(p.summe)}`)).join("");
  const ende = punkte[punkte.length - 1];
  return (
    <div ref={ref}>
      {w > 0 && (
        <svg width={breite} height={hoehe} role="img" aria-label={`${titel}: ${ende.summe} insgesamt`} className="block overflow-visible">
          <path d={`${stufen}V${y(0)}H${x(punkte[0].tag)}Z`} fill="var(--accent-strong)" opacity={0.15} />
          <path d={stufen} fill="none" stroke="var(--accent-strong)" strokeWidth={2} />
          <text x={breite - 28} y={y(ende.summe) + 4} className="fill-[var(--fg-soft)] text-[11px]">
            {ende.summe}
          </text>
          <text x={0} y={hoehe - 3} className="fill-[var(--muted)] text-[11px]">
            {tagKurz(punkte[0].tag)}
          </text>
          <text x={innen} y={hoehe - 3} textAnchor="end" className="fill-[var(--muted)] text-[11px]">
            heute
          </text>
        </svg>
      )}
    </div>
  );
}

function Tabelle({ kopf, zeilen }: { kopf: string[]; zeilen: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            {kopf.map((k, i) => (
              <th key={k} className={`border-b border-line px-1.5 py-1.5 text-xs font-medium text-muted sm:px-2.5 ${i === 0 ? "pl-0 text-left" : "text-right"}`}>
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {zeilen.map((z) => (
            <tr key={String(z[0])}>
              {z.map((c, i) => (
                <td
                  key={i}
                  className={`border-b border-line px-1.5 py-1.5 tabular-nums sm:px-2.5 ${i === 0 ? "min-w-24 max-w-32 whitespace-normal break-words pl-0 text-left text-fg sm:max-w-none" : "whitespace-nowrap text-right text-fg-soft"}`}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SPEICHER = "wortwinkel:dashboard-ausgeblendet";
const SPEICHER_EVENT = "wortwinkel:dashboard-ausgeblendet-geaendert";

function leseSpeicher(): string {
  try {
    return localStorage.getItem(SPEICHER) ?? "";
  } catch {
    return "";
  }
}

function abonniere(cb: () => void) {
  window.addEventListener(SPEICHER_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(SPEICHER_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

// Welche Konten mitzählen: Voreinstellung alle außer Admin-Konten; die Wahl bleibt im Browser gespeichert (ausgeblendet werden Konten, neue zählen also mit).
function KontenFilter({ daten, auswahl, onChange }: { daten: DashboardDaten; auswahl: Auswahl; onChange: (a: Set<string>) => void }) {
  const [offen, setOffen] = useState(false);
  const konten = useMemo(() => [...daten.konten].sort((a, b) => Number(b.ich) - Number(a.ich) || a.konto.localeCompare(b.konto, "de")), [daten.konten]);
  const setze = (a: Set<string>) => onChange(a);
  const umschalten = (id: string) => {
    const neu = new Set(auswahl);
    if (neu.has(id)) neu.delete(id);
    else neu.add(id);
    setze(neu);
  };
  const quick = "rounded-lg border border-line px-2.5 py-1 text-xs text-fg-soft transition hover:bg-surface-2 hover:text-fg";
  return (
    <div className="w-full">
      <button
        type="button"
        aria-expanded={offen}
        aria-controls="dashboard-konten"
        onClick={() => setOffen((o) => !o)}
        className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm text-fg transition hover:bg-surface-2"
      >
        Konten: {auswahl.size} von {daten.konten.length}
        <ChevronDown className={`h-4 w-4 text-muted transition-transform ${offen ? "rotate-180" : ""}`} strokeWidth={2} />
      </button>
      {offen && (
        <div id="dashboard-konten" className={`${card} mt-2`}>
          <div className="mb-3 flex flex-wrap gap-2">
            <button type="button" className={quick} onClick={() => setze(alleKonten(daten))}>
              Alle
            </button>
            <button type="button" className={quick} onClick={() => setze(standardAuswahl(daten))}>
              Ohne Admin-Konten
            </button>
            <button type="button" className={quick} onClick={() => setze(new Set())}>
              Keine
            </button>
          </div>
          <ul className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
            {konten.map((k) => (
              <li key={k.id}>
                <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm text-fg">
                  <input type="checkbox" checked={auswahl.has(k.id)} onChange={() => umschalten(k.id)} className="h-4 w-4 shrink-0" style={{ accentColor: "var(--accent-strong)" }} />
                  <span className="min-w-0 truncate" title={k.konto}>
                    {k.konto}
                  </span>
                  {k.ich && <span className="shrink-0 text-xs text-muted">Admin</span>}
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function DashboardView({ daten }: { daten: DashboardDaten }) {
  const [zeit, setZeit] = useState<Zeitraum>("30");

  // Gespeicherte Wahl (ausgeblendete Konten, pro Gerät); ohne Speicherstand gilt die Voreinstellung
  const gespeichert = useSyncExternalStore(abonniere, leseSpeicher, () => "");
  const aus = useMemo<Set<string> | null>(() => {
    try {
      return gespeichert ? new Set(JSON.parse(gespeichert) as string[]) : null;
    } catch {
      return null;
    }
  }, [gespeichert]);
  const wer = useMemo<Auswahl>(() => (aus ? new Set(daten.konten.filter((k) => !aus.has(k.id)).map((k) => k.id)) : standardAuswahl(daten)), [aus, daten]);
  const waehle = (a: Set<string>) => {
    const ausgeblendet = daten.konten.filter((k) => !a.has(k.id)).map((k) => k.id);
    try {
      localStorage.setItem(SPEICHER, JSON.stringify(ausgeblendet));
    } catch {
      // Speicher voll oder gesperrt: die Wahl wird dann nicht gemerkt
    }
    window.dispatchEvent(new Event(SPEICHER_EVENT));
  };

  const k = useMemo(() => kennzahlen(daten, wer), [daten, wer]);
  const abschnitte = useMemo(() => verlauf(daten, wer, zeit), [daten, wer, zeit]);
  const anw = useMemo(() => anwesenheit(daten, wer, abschnitte), [daten, wer, abschnitte]);
  const leute = useMemo(() => mitglieder(daten, wer, anw), [daten, wer, anw]);
  const stufen = useMemo(() => trichter(daten, wer), [daten, wer]);
  const kurven = useMemo(() => wachstumskurve(daten, wer), [daten, wer]);
  const welten = useMemo(() => weltliste(daten, wer), [daten, wer]);
  const bestand = useMemo(() => bestandsliste(daten, wer), [daten, wer]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="max-w-[60ch] text-lg leading-relaxed text-fg">
          In den letzten 7 Tagen waren <b>{k.da7}</b> Personen da, <b>{k.schrieb7}</b> davon haben etwas geschrieben.
        </p>
        <div className="mt-3 flex flex-wrap items-start gap-2">
          <Segment
            label="Zeitraum"
            value={zeit}
            onChange={setZeit}
            options={[
              { value: "30", label: "30 Tage" },
              { value: "90", label: "90 Tage" },
              { value: "alles", label: "Alles" },
            ]}
          />
          <KontenFilter daten={daten} auswahl={wer} onChange={waehle} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Da gewesen" value={k.da7} hint={`von ${k.personen} Konten, 7 Tage`} />
        <Stat label="Haben geschrieben" value={k.schrieb7} hint={`Woche davor: ${k.schriebVor}`} />
        <Stat label="Texte und Nachrichten" value={k.texte7} hint={`Woche davor: ${k.texteVor}`} />
        <Stat label="Neue Konten" value={k.neu30} hint="in den letzten 30 Tagen" />
      </div>

      <Section title="Wer war wann da" sub="Eine Zeile je Person, ein Kästchen je Tag (bei längeren Zeiträumen je Woche). Rechts: Tage mit Besuch oder Geschriebenem.">
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          <li className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: "var(--accent-strong)" }} />
            geschrieben, je kräftiger desto mehr
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ border: "1.5px solid var(--accent-strong)" }} />
            nur da gewesen (wird erst seit dem 9. Dezember 2026 gezählt)
          </li>
        </ul>
        <Gitter rows={anw} />
      </Section>

      <Section title="Wie viele schreiben" sub="Verschiedene Personen mit mindestens einem Text, je Tag oder Woche.">
        <Saeulen rows={abschnitte} serien={[{ key: "personen", label: "Personen", color: "var(--accent-strong)" }]} label="Schreibende Personen im Zeitverlauf" />
      </Section>

      <Section title="Was geschrieben wird">
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {SERIEN.map((s) => (
            <li key={s.key} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
        <Saeulen rows={abschnitte} serien={[...SERIEN]} label="Texte nach Art im Zeitverlauf" />
      </Section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-xl text-fg">Wachstum seit dem Start</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(["konto", "charakter", "welt"] as const).map((art) => (
            <div key={art} className={card}>
              <p className="mb-2 text-sm text-fg-soft">{art === "konto" ? "Konten" : art === "charakter" ? "Charaktere" : "Welten"}</p>
              <Linie punkte={kurven.filter((p) => p.art === art)} titel={art === "konto" ? "Konten" : art === "charakter" ? "Charaktere" : "Welten"} />
            </div>
          ))}
        </div>
      </section>

      <Section title="Wie weit kommen sie" sub="Anteil aller Konten, seit dem Start.">
        <ul className="flex flex-col gap-3">
          {stufen.map((s) => (
            <li key={s.schritt} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between text-sm">
                <span className="text-fg">{s.schritt}</span>
                <span className="text-xs text-muted">
                  {s.n} · {s.anteil} %
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-accent-strong" style={{ width: `${s.anteil}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Mitglieder" sub="Aktive Tage und Texte gelten für den gewählten Zeitraum.">
        <Tabelle
          kopf={["Name", "Aktive Tage", "Texte", "Zuletzt da", "Charaktere", "Welten", "Dabei seit"]}
          zeilen={leute.map((m) => [m.konto, m.tage, m.texte, m.zuletzt, m.charaktere, m.welten, m.seit])}
        />
      </Section>

      <Section title="Welten">
        <Tabelle
          kopf={["Welt", "Einträge, 30 Tage", "Einträge gesamt", "Mitglieder", "Charaktere", "Szenen", "Letzter Eintrag"]}
          zeilen={welten.map((w) => [w.welt, w.eintraege30, w.eintraege, w.mitglieder, w.charaktere, w.szenen, w.zuletzt])}
        />
      </Section>

      <Section title="Alles, was es gibt">
        <Tabelle kopf={["Was", "Anzahl"]} zeilen={bestand.map((b) => [b.was, b.n])} />
      </Section>

      <details className="text-sm text-muted">
        <summary className="cursor-pointer">Was zählt und was nicht</summary>
        <div className="mt-2 flex max-w-[70ch] flex-col gap-2">
          <p>Testkonten, das offizielle Konto, gelöschte Konten und die Übungswelt zählen nie mit. Welche Konten mitzählen, wählst du oben unter „Konten“. Voreingestellt sind alle außer den Admin-Konten, deine Wahl bleibt in diesem Browser gespeichert.</p>
          <p>„Texte“ sind Szenen-Einträge, Chat-Nachrichten, Beiträge, Kommentare und gespeicherte Wiki-Stände. Gelöschtes zählt nicht mehr mit.</p>
          <p>Geschriebenes ist seit dem Start am 6. September 2026 sichtbar. Besuche ohne Geschriebenes erst seit dem 9. Dezember 2026. Namen und Zahlen stehen hier, Inhalte nie.</p>
        </div>
      </details>
    </div>
  );
}
