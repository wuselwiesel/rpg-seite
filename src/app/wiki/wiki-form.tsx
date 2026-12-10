"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Lock, Plus } from "lucide-react";
import { createWikiPage, updateWikiPage } from "./actions";
import { RichTextEditor } from "@/components/rich-text-editor";
import { AvatarUpload } from "@/components/avatar-upload";
import { PageIconField } from "./page-icon-field";
import { GalleryUpload } from "@/components/gallery-upload";
import { ProfileFieldsEditor } from "@/components/profile-fields-editor";
import { SecretItemsEditor, type ShareTarget } from "@/components/secret-items-editor";
import type { SecretItem } from "@/lib/secret-items";
import { useDraft } from "@/lib/use-draft";
import { mergeFields, outlineHtml, usesPortraitImage, wikiTypeOf, type WikiType } from "@/lib/wiki-types";
import { ExtraTypesPicker } from "./extra-types-picker";
import { TocSettings } from "./toc-settings";
import { parseToc, resolveToc } from "@/lib/wiki-toc";
import { TypeDialog } from "./einstellungen/types-manager";
import { useWikiTypes } from "@/components/wiki-types-context";
import { WikiTypeIcon } from "@/components/wiki-type-icon";
import { stripHtml } from "@/lib/strip-html";
import { EventDateRange } from "@/components/event-date-fields";
import { DEFAULT_CALENDAR, datesFromRow, type WikiCalendar } from "@/lib/wiki-calendar";
import type { ProfileField } from "@/lib/profile-fields";
import type { FolderOption, PageOption } from "@/lib/wiki-tree";
import type { WikiPage } from "@/lib/types";
import { SearchSelect } from "@/components/search-select";

const input = "rounded-lg border border-line bg-app px-3 py-2 text-fg outline-none focus:border-accent";
const card = "flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 @xl:p-6";

// Arten, bei denen ein Zeitpunkt im Formular angeboten wird; Seiten mit schon gesetztem Zeitpunkt zeigen ihn immer
const DATED_TYPES = new Set(["ereignis", "wichtiger_moment", "ritual", "zeremonie"]);

// Kurze, stabile Kennung für den Namen eines Entwurfs
function draftHash(value: string): string {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (Math.imul(31, h) + value.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function WikiForm({
  page,
  folders,
  parentChoices,
  linkTargets,
  characters = [],
  calendar = DEFAULT_CALENDAR,
  defaults,
  canSetDraft = true,
  secretItems = null,
  shareTargets = [],
  partnerId = null,
  friendId = null,
  worldToc = null,
}: {
  page?: WikiPage;
  folders: FolderOption[];
  parentChoices: PageOption[];
  linkTargets: { id: string; title: string }[];
  characters?: { id: string; name: string; avatar_url: string | null }[];
  calendar?: WikiCalendar;
  // content: Anfangstext, z. B. das Zitat aus einer Szene („Neue Seite“ beim Markieren)
  defaults?: { title?: string; folder?: string; parent?: string; type?: string; content?: string };
  // Entwurf nur für die, die die Seite angelegt haben.
  canSetDraft?: boolean;
  // Geheime Felder der Seite einer Figur (nur für die Besitzer:in); null = diese Seite hat keine
  secretItems?: SecretItem[] | null;
  // Figuren, für die ein geheimes Feld sichtbar gemacht werden kann (Vertraute)
  shareTargets?: ShareTarget[];
  partnerId?: string | null;
  friendId?: string | null;
  // Standard-Inhaltsverzeichnis der Welt (roher Wert); der der Art kommt aus den Arten
  worldToc?: unknown;
}) {
  const action = page ? updateWikiPage.bind(null, page.id) : createWikiPage;
  const [error, formAction, pending] = useActionState(action, null);
  const isNew = !page;
  // Neue Einträge: Entwurf im Browser merken (Bearbeiten lädt immer den gespeicherten Stand).
  // Mit Vorgaben aus einer Szene eigener Entwurf je Vorgabe, damit ein älterer Entwurf sie nicht überschreibt
  const draftKey = defaults?.content ? `draft:wiki-new:${draftHash(`${defaults.title ?? ""}|${defaults.content}`)}` : "draft:wiki-new";
  const { draft, restored, update, clear } = useDraft(draftKey, {
    title: defaults?.title ?? "",
    lead: "",
    aliases: "",
    tags: "",
    content: defaults?.content ?? "",
  });
  const [parent, setParent] = useState(page?.parent_page_id ?? defaults?.parent ?? "");
  const [folder, setFolder] = useState(page?.folder_id ?? defaults?.folder ?? "");
  const [fieldRows, setFieldRows] = useState<ProfileField[]>(page?.fields ?? []);
  const [fieldsKey, setFieldsKey] = useState(0);
  const dates = datesFromRow(page ?? {});

  const types = useWikiTypes();
  const [newTypeOpen, setNewTypeOpen] = useState(false);
  const [pageType, setPageType] = useState(wikiTypeOf(page?.page_type ?? defaults?.type, types)?.id ?? "");
  const [bodyHtml, setBodyHtml] = useState(page?.content ?? "");
  const [editorKey, setEditorKey] = useState(0);
  const [seed, setSeed] = useState<string | null>(null);
  const currentBody = isNew ? draft.content : bodyHtml;

  // Typ wählen: leere Felder und eine leere Gliederung werden vorbereitet. Was schon geschrieben steht, bleibt unberührt.
  function chooseType(id: string, known?: WikiType) {
    setPageType(id);
    const type = known ?? wikiTypeOf(id, types);
    if (!type) return;
    if (!fieldRows.some((f) => f.title.trim() || f.text.trim())) {
      setFieldRows(mergeFields(fieldRows, type));
      setFieldsKey((k) => k + 1);
    }
    if (stripHtml(currentBody).trim() === "" && !/<img\b/i.test(currentBody)) {
      const html = outlineHtml(type);
      setSeed(html);
      setBodyHtml(html);
      if (isNew) update({ content: html });
      setEditorKey((k) => k + 1);
    }
  }

  const parentTitle = parentChoices.find((p) => p.id === parent)?.label;

  return (
    <form action={formAction} onSubmit={() => isNew && clear()} className="flex flex-col gap-5">
      <input type="hidden" name="page_type" value={pageType} />
      <section className={card}>
        <div>
          <h2 className="font-serif text-xl text-fg">Art der Seite</h2>
          <p className="text-sm text-muted">
            Die Art bereitet Steckbrief und Gliederung vor. Beides kannst du frei ändern.{" "}
            <Link href="/wiki/einstellungen" className="text-accent underline underline-offset-2">
              Arten verwalten
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Art der Seite">
          <button
            type="button"
            role="radio"
            aria-checked={pageType === ""}
            onClick={() => setPageType("")}
            className={`rounded-full border px-3 py-1.5 text-sm transition ${pageType === "" ? "border-accent bg-accent/10 text-fg" : "border-line text-fg-soft hover:border-accent hover:text-accent"}`}
          >
            Keine
          </button>
          {types.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={pageType === t.id}
              title={t.hint}
              onClick={() => chooseType(t.id)}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition ${pageType === t.id ? "border-accent bg-accent/10 text-fg" : "border-line text-fg-soft hover:border-accent hover:text-accent"}`}
            >
              <WikiTypeIcon type={t.id} className="h-4 w-4" />
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <button
            type="button"
            onClick={() => setNewTypeOpen(true)}
            className="flex items-center gap-1.5 rounded-full border border-dashed border-line px-3 py-1.5 text-sm text-fg-soft transition hover:border-accent hover:text-accent"
          >
            <Plus className="h-4 w-4" strokeWidth={2} />
            Eigene Art
          </button>
          <ExtraTypesPicker onAdded={(t) => chooseType(t.id, t)} className="min-w-0 flex-1" />
        </div>
        {newTypeOpen && <TypeDialog type={null} onClose={() => setNewTypeOpen(false)} />}
      </section>

      <section className={card}>
        <label className="flex flex-col gap-1 text-sm text-fg-soft">
          Titel
          <input
            type="text"
            name="title"
            required
            maxLength={120}
            {...(isNew
              ? { value: draft.title, onChange: (e: React.ChangeEvent<HTMLInputElement>) => update({ title: e.target.value }) }
              : { defaultValue: page?.title })}
            className={`${input} font-serif text-2xl`}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-fg-soft">
          Kurztext
          <input
            type="text"
            name="lead"
            maxLength={300}
            placeholder="Ein bis zwei Sätze für Übersicht, Suche und Vorschau"
            {...(isNew
              ? { value: draft.lead, onChange: (e: React.ChangeEvent<HTMLInputElement>) => update({ lead: e.target.value }) }
              : { defaultValue: page?.lead ?? "" })}
            className={input}
          />
        </label>
      </section>

      <section className={card}>
        <h2 className="font-serif text-xl text-fg">Wo liegt die Seite?</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm text-fg-soft">
            Ordner
            <SearchSelect
              name="folder_id"
              value={parent ? "" : folder}
              disabled={Boolean(parent)}
              onChange={setFolder}
              ariaLabel="Ordner"
              emptyOption="Kein Ordner"
              placeholder="Ordner suchen …"
              className={`${input} disabled:opacity-60`}
              options={folders.map((f) => ({ value: f.id, label: f.label }))}
            />
            {parent && <span className="text-xs text-muted">Unterseiten liegen im Ordner ihrer Oberseite.</span>}
          </label>
          <label className="flex flex-col gap-1 text-sm text-fg-soft">
            Oberseite
            <SearchSelect name="parent_page_id" value={parent} onChange={setParent} ariaLabel="Oberseite" emptyOption="Keine, eigene Seite" placeholder="Seite suchen …" className={input} options={parentChoices.map((p) => ({ value: p.id, label: p.label }))} />
            {parentTitle && <span className="text-xs text-muted">Wird Unterseite von „{parentTitle.split(" › ").pop()}“.</span>}
          </label>
        </div>
      </section>

      {(DATED_TYPES.has(pageType) || Boolean(dates.start)) && (
        <section className={card}>
          <div>
            <h2 className="font-serif text-xl text-fg">Zeitpunkt (optional)</h2>
          </div>
          <EventDateRange calendar={calendar} dates={dates} labels={{ start: page?.event_label ?? null, end: page?.event_end_label ?? null }} type={pageType} />
        </section>
      )}

      <section className={card}>
        <div>
          <h2 className="font-serif text-xl text-fg">Steckbrief</h2>
        </div>
        <ProfileFieldsEditor key={fieldsKey} initial={fieldRows} />
      </section>

      {secretItems && (
        <section className={card}>
          <div>
            <h2 className="flex items-center gap-2 font-serif text-xl text-fg">
              <Lock className="h-4 w-4" strokeWidth={2} />
              Geheim (nur für dich sichtbar)
            </h2>
          </div>
          <input type="hidden" name="has_secret_fields" value="1" />
          <SecretItemsEditor initial={secretItems} people={shareTargets} partnerId={partnerId} friendId={friendId} />
        </section>
      )}

      <section className={card}>
        <h2 className="font-serif text-xl text-fg">Text</h2>
        {(restored || !isNew) && (
          <RichTextEditor
            key={editorKey}
            name="content"
            initialContent={seed ?? (isNew ? draft.content : page?.content)}
            onChange={(html) => {
              setBodyHtml(html);
              if (isNew) update({ content: html });
            }}
            placeholder="Beschreibung, Hintergrund, Regeln …"
            allowFontSelection
            allowBlocks
            wikiPages={linkTargets}
            wikiCharacters={characters}
          />
        )}
      </section>

      <TocSettings initial={parseToc(page?.toc)} bodyHtml={currentBody} inherited={resolveToc(types.find((t) => t.id === pageType)?.toc, worldToc)} pages={linkTargets} />

      <section className={card}>
        <h2 className="font-serif text-xl text-fg">Bilder</h2>
        <div className="flex flex-col gap-1 text-sm text-fg-soft">
          {usesPortraitImage(pageType, types) ? "Bild (Hochformat, wie ein Charakterbild)" : "Titelbild"}
          <AvatarUpload
            name="cover_image_url"
            initialUrl={page?.cover_image_url}
            displayName={page?.title ?? "Wiki-Seite"}
            bucket="wiki-covers"
            variant={usesPortraitImage(pageType, types) ? "portrait" : "standard"}
          />
        </div>
        <div className="flex flex-col gap-1 text-sm text-fg-soft">
          Icon (optional, kann durchsichtig sein)
          <PageIconField initial={page?.icon_url} displayName={page?.title ?? "Wiki-Seite"} />
          <span className="text-xs text-muted">Eigenes Bild (PNG, SVG oder WebP ohne Hintergrund: hochladen, ins Feld ziehen oder mit Strg/Cmd+V einfügen) oder ein vorhandenes Symbol. Es ersetzt das Bild in Karten und im Artikelkopf und wird nicht zugeschnitten.</span>
        </div>
        <div className="flex flex-col gap-1 text-sm text-fg-soft">
          Galerie
          <GalleryUpload initial={page?.gallery ?? []} />
          <span className="text-xs text-muted">Weitere Bilder erscheinen unter dem Text. Bilder mitten im Text fügst du mit dem Bild-Knopf im Editor ein.</span>
        </div>
      </section>

      <label className={`${card} gap-1 text-sm text-fg-soft`}>
        Alternative Namen (optional)
        <input
          type="text"
          name="aliases"
          {...(isNew
            ? { value: draft.aliases, onChange: (e: React.ChangeEvent<HTMLInputElement>) => update({ aliases: e.target.value }) }
            : { defaultValue: page?.aliases?.join(", ") })}
          placeholder="z. B. Kapelle, alte Kapelle"
          className={input}
        />
        <span className="text-xs text-muted">
          Kommen diese Wörter in Beiträgen oder Szenen vor, werden sie automatisch mit dieser Seite verlinkt (mit Kommas trennen).
        </span>
      </label>

      <label className={`${card} gap-1 text-sm text-fg-soft`}>
        Tags (optional)
        <input
          type="text"
          name="tags"
          {...(isNew
            ? { value: draft.tags ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => update({ tags: e.target.value }) }
            : { defaultValue: page?.tags?.join(", ") })}
          placeholder="z. B. Magie, Küste, Alte Zeit"
          className={input}
        />
        <span className="text-xs text-muted">Stichwörter, mit Kommas getrennt. Über sie findet man Seiten aus verschiedenen Ordnern zusammen.</span>
      </label>

      {canSetDraft && (
        <label className={`${card} flex-row items-start gap-3 text-sm text-fg-soft`}>
          <input type="checkbox" name="is_draft" defaultChecked={Boolean(page?.is_draft)} className="mt-1 h-4 w-4 accent-[var(--accent)]" />
          <span>
            <span className="font-medium text-fg">Entwurf</span>
            <span className="block text-xs text-muted">Nur du siehst die Seite. Mit „Veröffentlichen“ auf der Seite sehen sie alle in der Welt.</span>
          </span>
        </label>
      )}

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex items-center gap-3 border-t border-line bg-app/90 px-4 py-3 backdrop-blur lg:bottom-0 lg:mx-0 lg:rounded-xl lg:border lg:px-4">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-accent-strong px-5 py-2 font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "Speichere …" : page ? "Speichern" : "Seite erstellen"}
        </button>
        <Link href={page ? `/wiki/${page.id}` : "/wiki"} className="text-sm text-muted hover:text-fg">
          Abbrechen
        </Link>
      </div>
    </form>
  );
}
