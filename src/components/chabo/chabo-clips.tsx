"use client";

import { confirmDialog } from "@/components/confirm-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BookOpen, Bookmark, Download, FileDown, FolderPlus, MessageSquareQuote, MoreHorizontal, Pencil, Trash2, X, type LucideIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { EmojiHtml } from "@/components/custom-emoji-provider";
import { clipJumpHref, type Clip } from "@/lib/clips";
import { formatDateTime } from "@/lib/format";
import { createClipCollection, deleteClip, publishClipToWiki, deleteClipCollection, removeClipFromCollection, renameClipCollection, shareClipToSceneChat, updateClip } from "@/app/story/clip-actions";

type Collection = { id: string; name: string; clips: Clip[] };

type Row = {
  id: string;
  name: string;
  position: number;
  clip_collection_items: { position: number; scene_clips: Clip | null }[];
};

const card = "flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5 @xl:p-8 @4xl:gap-4 @4xl:p-6";
// Symbole oben rechts: mit Maus erst beim Darüberfahren, am Handy erst, wenn der Eintrag angetippt (aufgeklappt) ist
const REVEAL_C =
  "absolute right-2 top-2 flex items-center gap-0.5 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/c:opacity-100 [@media(hover:hover)]:focus-within:opacity-100 [@media(hover:none)]:pointer-events-none [@media(hover:none)]:opacity-0 [@media(hover:none)]:group-data-[open]/c:pointer-events-auto [@media(hover:none)]:group-data-[open]/c:opacity-100";
const REVEAL_K =
  "absolute right-1.5 top-1.5 flex items-center gap-0.5 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/k:opacity-100 [@media(hover:hover)]:focus-within:opacity-100 [@media(hover:none)]:pointer-events-none [@media(hover:none)]:opacity-0 [@media(hover:none)]:group-data-[open]/k:pointer-events-auto [@media(hover:none)]:group-data-[open]/k:opacity-100";
const iconBtn = "flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg";

// „Wichtige Momente“ im ChaBo: eigene Sammlungen mit gespeicherten Ausschnitten aus Szenen (privat, nur für die Besitzer:in).
export function ChaboClips({ characterId }: { characterId: string }) {
  const [collections, setCollections] = useState<Collection[] | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  // Von einer Notiz aus verlinkt: dieser Ausschnitt wird aufgeklappt und ins Bild gerückt
  const focusId = useSearchParams().get("ausschnitt");

  // Beim Ändern zählt der Zähler hoch und lädt die Sammlungen neu
  const [reload, setReload] = useState(0);
  const load = useCallback(() => setReload((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("clip_collections")
      .select("id, name, position, clip_collection_items(position, scene_clips(id, title, note, scene_title, story_post_id, items, created_at, wiki_page_id))")
      .eq("character_id", characterId)
      .order("position", { ascending: true })
      .returns<Row[]>()
      .then(({ data }) => {
        if (cancelled) return;
        setCollections(
          (data ?? []).map((c) => ({
            id: c.id,
            name: c.name,
            clips: [...c.clip_collection_items]
              .sort((x, y) => x.position - y.position)
              .map((i) => i.scene_clips)
              .filter((x): x is Clip => !!x),
          })),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [characterId, reload]);

  useEffect(() => {
    if (!focusId || collections === null) return;
    const t = window.setTimeout(() => {
      const el = [...document.querySelectorAll(`[id="ausschnitt-${focusId}"]`)].find((e) => (e as HTMLElement).offsetParent !== null);
      el?.scrollIntoView({ block: "center" });
    }, 150);
    return () => window.clearTimeout(t);
  }, [focusId, collections]);

  async function run(action: Promise<string | null>, okText?: string) {
    const error = await action;
    setMessage(error ? { ok: false, text: error } : okText ? { ok: true, text: okText } : null);
    if (!error) load();
  }

  if (collections === null) return null;

  return (
    <section aria-label="Wichtige Momente" className={card}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-serif text-xl text-fg">
          <Bookmark className="h-4 w-4 text-muted" strokeWidth={2} />
          Wichtige Momente
        </h2>
        <button type="button" onClick={() => setNewName("")} title="Neue Sammlung" aria-label="Neue Sammlung" className={iconBtn}>
          <FolderPlus className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>

      {newName !== null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(createClipCollection(characterId, newName)).then(() => setNewName(null));
          }}
          className="flex gap-2"
        >
          <input
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={60}
            placeholder="Name der Sammlung"
            aria-label="Name der Sammlung"
            className="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-2 text-base text-fg outline-none focus:border-accent sm:text-sm"
          />
          <button type="submit" disabled={!newName.trim()} className="rounded-md bg-accent-strong px-3 py-2 text-sm font-medium text-on-accent-strong disabled:bg-surface-2 disabled:text-muted">
            Anlegen
          </button>
          <button type="button" onClick={() => setNewName(null)} aria-label="Abbrechen" className={iconBtn}>
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </form>
      )}

      {message && (
        <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
          {message.text}
        </p>
      )}

      {collections.length === 0 ? (
        <p className="text-sm text-muted">Noch keine Ausschnitte.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {collections.map((c) => (
            <Disclosure
              key={c.id}
              group="c"
              defaultOpen={collections.length === 1 || (!!focusId && c.clips.some((x) => x.id === focusId))}
              className="rounded-xl border border-line px-4 py-3"
              head={
                <span className="text-sm font-medium text-fg">
                  {c.name} <span className="text-xs font-normal text-muted">{c.clips.length}</span>
                </span>
              }
              actions={
                <ActionMenu
                  label="Sammlung: weitere Aktionen"
                  items={[
                    { label: "Als PDF speichern", icon: FileDown, href: `/ausschnitte/pdf?sammlung=${c.id}` },
                    { label: "Als Text speichern", icon: Download, href: `/ausschnitte/export?sammlung=${c.id}` },
                    {
                      label: "Umbenennen",
                      icon: Pencil,
                      onClick: () => {
                        const name = window.prompt("Neuer Name der Sammlung", c.name);
                        if (name !== null) void run(renameClipCollection(c.id, name));
                      },
                    },
                    {
                      label: "Sammlung löschen",
                      icon: Trash2,
                      danger: true,
                      onClick: async () => {
                        if ((await confirmDialog({ message: `Sammlung „${c.name}“ löschen? Ausschnitte, die in keiner anderen Sammlung liegen, werden mitgelöscht.`, confirmLabel: "Löschen", danger: true }))) void run(deleteClipCollection(c.id));
                      },
                    },
                  ]}
                />
              }
            >
              {c.clips.length === 0 ? (
                <p className="mt-2 text-sm text-muted">Noch keine Ausschnitte.</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-2">
                  {c.clips.map((clip) => (
                    <li key={clip.id} id={`ausschnitt-${clip.id}`}>
                      <ClipView
                        clip={clip}
                        defaultOpen={clip.id === focusId}
                        onRemove={() => void run(removeClipFromCollection(c.id, clip.id))}
                        onDelete={async () => {
                          if ((await confirmDialog({ message: `„${clip.title}“ aus allen Sammlungen löschen?`, confirmLabel: "Löschen", danger: true }))) void run(deleteClip(clip.id));
                        }}
                        onEdit={() => {
                          const title = window.prompt("Titel", clip.title);
                          if (title === null) return;
                          const note = window.prompt("Notiz", clip.note ?? "");
                          if (note === null) return;
                          void run(updateClip(clip.id, title, note));
                        }}
                        onShare={() => void run(shareClipToSceneChat(clip.id), "Im Chat der Szene geteilt.")}
                        onWiki={async () => {
                          if (!(await confirmDialog({ message: `„${clip.title}“ im Wiki für alle in der Welt zeigen?`, confirmLabel: "Zeigen", danger: false }))) return;
                          void run(publishClipToWiki(clip.id).then((r) => ("error" in r ? r.error : null)), "Im Wiki für alle gezeigt.");
                        }}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Disclosure>
          ))}
        </div>
      )}
    </section>
  );
}

function ClipView({ clip, defaultOpen, onRemove, onDelete, onEdit, onShare, onWiki }: { clip: Clip; defaultOpen: boolean; onRemove: () => void; onDelete: () => void; onEdit: () => void; onShare: () => void; onWiki: () => void }) {
  return (
    <Disclosure
      group="k"
      defaultOpen={defaultOpen}
      className="rounded-lg bg-surface-2 px-3 py-2"
      head={
        <>
          <span className="text-sm font-medium text-fg">{clip.title}</span>
          {clip.scene_title && <span className="ml-2 text-xs text-muted">{clip.scene_title}</span>}
        </>
      }
      actions={
        <ActionMenu
          label="Ausschnitt: weitere Aktionen"
          items={[
            { label: "Als PDF speichern", icon: FileDown, href: `/ausschnitte/pdf?ausschnitt=${clip.id}` },
            ...(clip.story_post_id ? [{ label: "Im Chat der Szene teilen", icon: MessageSquareQuote, onClick: onShare }] : []),
            ...(clip.story_post_id && !clip.wiki_page_id ? [{ label: "Im Wiki für alle zeigen", icon: BookOpen, onClick: onWiki }] : []),
            { label: "Titel und Notiz ändern", icon: Pencil, onClick: onEdit },
            { label: "Aus Sammlung entfernen", icon: X, onClick: onRemove },
            { label: "Ausschnitt löschen", icon: Trash2, danger: true, onClick: onDelete },
          ]}
        />
      }
    >
      {clip.note && <p className="mt-2 whitespace-pre-wrap text-sm italic text-fg-soft">{clip.note}</p>}
      <div className="mt-2 flex flex-col gap-2">
        {clip.items.map((item) => (
          <div key={item.id} className="rounded-lg border border-line bg-surface px-3 py-2">
            <p className="text-xs text-muted">
              <span className="font-medium text-fg">{item.author}</span> · {formatDateTime(item.at)}
            </p>
            <EmojiHtml className="post-content mt-1 text-sm text-fg-soft" html={item.html} />
          </div>
        ))}
      </div>
      {clip.wiki_page_id && (
        <Link href={`/wiki/${clip.wiki_page_id}`} className="mr-1 mt-2 inline-block rounded-full px-3 py-1 text-sm text-accent transition hover:bg-surface">
          Im Wiki
        </Link>
      )}
      {clip.story_post_id && (
        <Link href={clipJumpHref(clip.story_post_id, clip.items.map((i) => i.id))} className="mt-2 inline-block rounded-full px-3 py-1 text-sm text-accent transition hover:bg-surface">
          Zur Szene
        </Link>
      )}
    </Disclosure>
  );
}

// Auf- und zuklappbarer Eintrag; die Symbole sitzen oben rechts (siehe REVEAL_C/REVEAL_K)
function Disclosure({
  group,
  head,
  actions,
  className,
  defaultOpen = false,
  children,
}: {
  group: "c" | "k";
  head: React.ReactNode;
  actions: React.ReactNode;
  className: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div data-open={open ? "" : undefined} className={`${group === "c" ? "group/c" : "group/k"} relative ${className}`}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="block w-full cursor-pointer pr-10 text-left">
        {head}
      </button>
      <div className={group === "c" ? REVEAL_C : REVEAL_K}>{actions}</div>
      {open && children}
    </div>
  );
}

type MenuItem = { label: string; icon: LucideIcon; onClick?: () => void; href?: string; danger?: boolean };

// Ein Symbol (drei Punkte) statt vieler einzelner: öffnet eine kurze Liste mit beschrifteten Aktionen
function ActionMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const itemCls = (danger?: boolean) => `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-surface-2 ${danger ? "text-red-600 dark:text-red-400" : "text-fg"}`;
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} title={label} aria-label={label} className={iconBtn}>
        <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-60 rounded-xl border border-line bg-surface p-1 shadow-lg">
          {items.map((item) =>
            item.href ? (
              <a key={item.label} role="menuitem" href={item.href} download onClick={() => setOpen(false)} className={itemCls(item.danger)}>
                <item.icon className="h-4 w-4 shrink-0 text-muted" strokeWidth={2} />
                {item.label}
              </a>
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
                className={itemCls(item.danger)}
              >
                <item.icon className={`h-4 w-4 shrink-0 ${item.danger ? "" : "text-muted"}`} strokeWidth={2} />
                {item.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
