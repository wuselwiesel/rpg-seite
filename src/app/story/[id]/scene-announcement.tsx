"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { confirmDialog, alertDialog } from "@/components/confirm-dialog";
import { deleteStoryEntry, updateAnnouncement } from "../actions";

// Ankündigung in der Szene („Ein neuer Tag“): ruhiger Zwischentitel mit Überschrift und Beschreibung, ohne Nummer
export function SceneAnnouncement({
  id,
  storyPostId,
  title,
  text,
  canEdit,
  canDelete,
}: {
  id: string;
  storyPostId: string;
  title: string;
  text: string | null;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const err = await updateAnnouncement(id, storyPostId, new FormData(e.currentTarget));
    setPending(false);
    if (err) setError(err);
    else {
      setEditing(false);
      router.refresh();
    }
  }

  async function remove() {
    if (!(await confirmDialog({ message: "Diese Ankündigung entfernen?", confirmLabel: "Entfernen", danger: true }))) return;
    const err = await deleteStoryEntry(id, storyPostId);
    if (err) void alertDialog(err);
    else router.refresh();
  }

  if (editing) {
    return <AnnouncementForm defaultTitle={title} defaultText={text ?? ""} pending={pending} error={error} submitLabel="Speichern" onSubmit={save} onCancel={() => setEditing(false)} />;
  }

  return (
    <div id={`ankuendigung-${id}`} className="group my-6 scroll-mt-28 px-2 text-center">
      <div className="flex items-center justify-center gap-3 text-muted" aria-hidden>
        <span className="h-px max-w-36 flex-1 bg-line" />
        <span className="font-serif text-sm">✦</span>
        <span className="h-px max-w-36 flex-1 bg-line" />
      </div>
      <h3 className="mt-2.5 font-serif text-2xl leading-tight text-fg">{title}</h3>
      {text && <p className="mx-auto mt-1.5 max-w-md whitespace-pre-line font-serif text-[15px] italic leading-relaxed text-fg-soft">{text}</p>}
      <div className="mx-auto mt-3.5 h-px w-10 bg-line" aria-hidden />
      {(canEdit || canDelete) && (
        <div className="mt-1 flex justify-center gap-3">
          {canEdit && (
            <button type="button" onClick={() => setEditing(true)} className="text-xs text-muted transition hover:text-fg md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100">
              Ankündigung bearbeiten
            </button>
          )}
          {canDelete && (
            <button type="button" onClick={remove} className="text-xs text-muted transition hover:text-red-500 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100">
              Ankündigung entfernen
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function AnnouncementForm({
  defaultTitle = "",
  defaultText = "",
  pending,
  error,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  defaultTitle?: string;
  defaultText?: string;
  pending: boolean;
  error: string | null;
  submitLabel: string;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  return (
    <form onSubmit={onSubmit} className="my-4 flex flex-col gap-3 rounded-lg bg-surface-2 p-3">
      <input
        type="text"
        name="title"
        required
        maxLength={100}
        defaultValue={defaultTitle}
        placeholder="Ein neuer Tag"
        aria-label="Überschrift"
        className="rounded-md border border-line bg-surface px-3 py-2 text-center font-serif text-xl text-fg outline-none focus:border-accent"
      />
      <textarea
        name="text"
        rows={2}
        maxLength={600}
        defaultValue={defaultText}
        placeholder="Beschreibung"
        aria-label="Beschreibung"
        className="rounded-md border border-line bg-surface px-3 py-2 text-base text-fg outline-none focus:border-accent sm:text-sm"
      />
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className="rounded-md bg-accent-strong px-3 py-1.5 text-xs font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50">
          {pending ? "Speichert..." : submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="rounded-md px-3 py-1.5 text-xs text-muted hover:text-fg">
          Abbrechen
        </button>
      </div>
    </form>
  );
}
