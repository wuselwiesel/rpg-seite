"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { MoreHorizontal, Pencil, Plus, Quote, Search, Trash2, X } from "lucide-react";
import { WikiCrumbs } from "../wiki-crumbs";
import { clipJumpHref } from "@/lib/clips";
import { alertDialog, confirmDialog } from "@/components/confirm-dialog";
import { countByCollection, groupByAuthor, matchesQuery, quotesIn, type WikiQuote, type WikiQuoteCollection } from "@/lib/wiki-quotes";
import { createQuoteCollection, deleteQuoteCollection, deleteWikiQuote, moveWikiQuote, renameQuoteCollection, updateWikiQuoteNote } from "./actions";

const dayFormat = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" });
const field = "rounded-lg border border-line bg-app px-3 py-2 text-base text-fg outline-none focus:border-accent sm:text-sm";
const chip = (active: boolean) => `flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${active ? "bg-accent-strong text-on-accent-strong" : "bg-surface-2 text-fg-soft hover:text-fg"}`;

type Props = {
  worldId: string;
  userId: string;
  isAdmin: boolean;
  collections: WikiQuoteCollection[];
  quotes: WikiQuote[];
  names: Record<string, string>;
};

export function QuotesView({ worldId, userId, isAdmin, collections, quotes, names }: Props) {
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => countByCollection(quotes), [quotes]);
  const collectionName = useMemo(() => new Map(collections.map((c) => [c.id, c.name])), [collections]);
  // Gibt es die gewählte Sammlung nicht mehr (gelöscht), zeigt die Seite wieder alle
  const current = selected && collectionName.has(selected) ? selected : null;
  const currentCollection = collections.find((c) => c.id === current) ?? null;
  const visible = useMemo(() => quotesIn(quotes, current).filter((q) => matchesQuery(q, query)), [quotes, current, query]);
  const canManageCurrent = !!currentCollection && (isAdmin || currentCollection.created_by === userId);

  async function run(job: () => Promise<string | null>) {
    setBusy(true);
    try {
      const error = await job();
      if (error) void alertDialog(error);
      else router.refresh();
      return !error;
    } catch {
      void alertDialog("Das hat nicht geklappt. Bitte noch einmal versuchen.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addCollection() {
    if (!newName.trim()) return;
    if (await run(() => createQuoteCollection(worldId, newName))) {
      setNewName("");
      setAdding(false);
    }
  }

  async function renameCollection() {
    if (!currentCollection || !renameValue.trim()) return;
    if (await run(() => renameQuoteCollection(currentCollection.id, renameValue))) setRenaming(false);
  }

  async function removeCollection() {
    if (!currentCollection) return;
    const n = counts.get(currentCollection.id) ?? 0;
    const ok = await confirmDialog({
      message: n > 0 ? `Die Sammlung „${currentCollection.name}“ mit ${n === 1 ? "einem Zitat" : `${n} Zitaten`} für alle löschen? Das lässt sich nicht rückgängig machen.` : `Die leere Sammlung „${currentCollection.name}“ löschen?`,
      confirmLabel: "Löschen",
    });
    if (ok && (await run(() => deleteQuoteCollection(currentCollection.id)))) setSelected(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <WikiCrumbs crumbs={[]} />
        <h1 className="flex items-center gap-3 font-serif text-4xl text-fg @xl:text-5xl">
          <Quote className="h-8 w-8 text-accent" strokeWidth={1.5} />
          Zitate
        </h1>
        <p className="max-w-2xl text-sm text-fg-soft">
          Gesammelte Sätze aus den Szenen, für alle in der Welt sichtbar. Markiere in einer Szene eine Textstelle und tippe auf das Zitate-Symbol, dann landet sie hier.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setSelected(null)} className={chip(current === null)} aria-pressed={current === null}>
          Alle
          <span className="text-xs opacity-75">{quotes.length}</span>
        </button>
        {collections.map((c) => (
          <button key={c.id} type="button" onClick={() => setSelected(c.id)} className={chip(current === c.id)} aria-pressed={current === c.id}>
            {c.name}
            <span className="text-xs opacity-75">{counts.get(c.id) ?? 0}</span>
          </button>
        ))}
        {adding ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              void addCollection();
            }}
          >
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} placeholder="Name der Sammlung" aria-label="Name der neuen Sammlung" className={`${field} w-48`} />
            <button type="submit" disabled={busy || !newName.trim()} className="rounded-lg bg-accent-strong px-3 py-2 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50">
              Anlegen
            </button>
            <button type="button" onClick={() => setAdding(false)} aria-label="Abbrechen" className="rounded-full p-2 text-muted transition hover:bg-surface-2 hover:text-fg">
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="flex items-center gap-1.5 rounded-full border border-dashed border-line px-3.5 py-1.5 text-sm text-muted transition hover:border-accent hover:text-fg">
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            Sammlung
          </button>
        )}
      </div>

      {currentCollection && canManageCurrent && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {renaming ? (
            <form
              className="flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void renameCollection();
              }}
            >
              <input autoFocus value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={60} aria-label="Neuer Name" className={`${field} w-48`} />
              <button type="submit" disabled={busy || !renameValue.trim()} className="rounded-lg bg-accent-strong px-3 py-2 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50">
                Umbenennen
              </button>
              <button type="button" onClick={() => setRenaming(false)} className="rounded-lg px-3 py-2 text-muted transition hover:text-fg">
                Abbrechen
              </button>
            </form>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setRenameValue(currentCollection.name);
                  setRenaming(true);
                }}
                className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-muted transition hover:bg-surface-2 hover:text-fg"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
                Umbenennen
              </button>
              <button type="button" disabled={busy} onClick={() => void removeCollection()} className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-muted transition hover:bg-surface-2 hover:text-red-600 dark:hover:text-red-400">
                <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                Sammlung löschen
              </button>
            </>
          )}
        </div>
      )}

      {quotes.length > 0 && (
        <label className="relative block max-w-md">
          <span className="sr-only">Zitate durchsuchen</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" strokeWidth={2} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Zitate durchsuchen" className={`${field} w-full pl-9`} />
        </label>
      )}

      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
          {quotes.length === 0 ? "Noch keine Zitate. Markiere in einer Szene eine Textstelle und tippe auf das Zitate-Symbol." : query.trim() ? "Nichts gefunden." : "In dieser Sammlung liegt noch nichts."}
        </p>
      ) : (
        <ul className="grid gap-4 @3xl:grid-cols-2">
          {visible.map((q) => (
            <li key={q.id}>
              <QuoteCardLarge
                quote={q}
                collections={collections}
                collectionLabel={current === null ? collectionName.get(q.collection_id) : undefined}
                savedBy={q.created_by ? names[q.created_by] : undefined}
                canManage={isAdmin || q.created_by === userId}
                onChanged={() => router.refresh()}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Das Zitat so gesetzt wie im Chat: Anführungszeichen, kursiv, darunter „— Name“, Balken am Rand
function QuoteCardLarge({
  quote,
  collections,
  collectionLabel,
  savedBy,
  canManage,
  onChanged,
}: {
  quote: WikiQuote;
  collections: WikiQuoteCollection[];
  collectionLabel?: string;
  savedBy?: string;
  canManage: boolean;
  onChanged: () => void;
}) {
  const groups = groupByAuthor(quote.items);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(quote.note ?? "");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  async function run(job: () => Promise<string | null>) {
    setBusy(true);
    try {
      const error = await job();
      if (error) void alertDialog(error);
      else onChanged();
      return !error;
    } catch {
      void alertDialog("Das hat nicht geklappt. Bitte noch einmal versuchen.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setMenu(false);
    if (await confirmDialog({ message: "Dieses Zitat für alle aus dem Wiki löschen?", confirmLabel: "Löschen" })) await run(() => deleteWikiQuote(quote.id));
  }

  const itemCls = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-surface-2";

  return (
    <figure className="relative flex h-full flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="rounded-lg border-l-4 border-accent/70 bg-surface-2 px-3.5 py-3">
        {groups.map((g, i) => (
          <div key={i} className={i > 0 ? "mt-3" : ""}>
            <blockquote className="whitespace-pre-line text-base font-medium italic leading-snug text-fg">
              <Quote className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-accent opacity-80" strokeWidth={2.25} aria-hidden />
              {g.texts.map((t, j) => (
                <span key={j} className={j > 0 ? "mt-1.5 block" : ""}>
                  „{t}“
                </span>
              ))}
            </blockquote>
            <figcaption className="mt-1 text-sm font-semibold not-italic text-fg-soft">— {g.author}</figcaption>
          </div>
        ))}
      </div>

      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => updateWikiQuoteNote(quote.id, note)).then((ok) => ok && setEditing(false));
          }}
        >
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} autoFocus aria-label="Notiz" className={`${field} resize-y`} />
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="rounded-lg bg-accent-strong px-3 py-1.5 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50">
              Speichern
            </button>
            <button
              type="button"
              onClick={() => {
                setNote(quote.note ?? "");
                setEditing(false);
              }}
              className="rounded-lg px-3 py-1.5 text-sm text-muted transition hover:text-fg"
            >
              Abbrechen
            </button>
          </div>
        </form>
      ) : (
        quote.note && <p className="whitespace-pre-line text-sm text-fg-soft">{quote.note}</p>
      )}

      <div className="mt-auto flex items-start justify-between gap-2 text-xs text-muted">
        <div className="flex min-w-0 flex-col gap-0.5">
          {quote.story_post_id ? (
            <Link href={clipJumpHref(quote.story_post_id, quote.entry_ids)} className="truncate font-medium text-accent hover:underline" title="Zur Stelle in der Szene springen">
              {quote.scene_title || "Zur Szene"}
            </Link>
          ) : (
            quote.scene_title && <span className="truncate">{quote.scene_title}</span>
          )}
          <span>
            {collectionLabel && <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-fg-soft">{collectionLabel}</span>}
            {savedBy ? `gespeichert von ${savedBy}` : "gespeichert"} am {dayFormat.format(new Date(quote.created_at))}
          </span>
        </div>
        {canManage && (
          <div ref={ref} className="relative shrink-0">
            <button type="button" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu} title="Mehr" aria-label="Mehr" className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg">
              <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
            </button>
            {menu && (
              <div role="menu" className="absolute bottom-full right-0 z-30 mb-1 w-60 rounded-xl border border-line bg-surface p-1 text-fg shadow-lg">
                <button
                  type="button"
                  role="menuitem"
                  className={itemCls}
                  onClick={() => {
                    setMenu(false);
                    setEditing(true);
                  }}
                >
                  <Pencil className="h-4 w-4 shrink-0 text-muted" strokeWidth={2} />
                  {quote.note ? "Notiz ändern" : "Notiz hinzufügen"}
                </button>
                {collections.length > 1 && (
                  <label className={`${itemCls} cursor-pointer`}>
                    <span className="shrink-0 text-muted">In</span>
                    <select
                      value={quote.collection_id}
                      disabled={busy}
                      onChange={(e) => {
                        setMenu(false);
                        void run(() => moveWikiQuote(quote.id, e.target.value));
                      }}
                      aria-label="In andere Sammlung verschieben"
                      className="min-w-0 flex-1 rounded-md border border-line bg-app px-2 py-1 text-sm text-fg"
                    >
                      {collections.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button type="button" role="menuitem" className={`${itemCls} text-red-600 dark:text-red-400`} onClick={() => void remove()}>
                  <Trash2 className="h-4 w-4 shrink-0" strokeWidth={2} />
                  Löschen
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </figure>
  );
}
