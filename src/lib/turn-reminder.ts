// Wer steht in der Erinnerung „… wartet auf dich“? Der Charakter, mit dem man in der Szene zuletzt geschrieben hat,
// nicht der gerade oben ausgewählte (sonst steht nach Nicks Beitrag auf einmal Lucian da).

export type ReminderEntry = {
  kind: string | null;
  mask_id: string | null;
  branch_id: string | null;
  character: { name: string; avatar_url: string | null; owner_id: string } | null;
};

export type ReminderWriter = { name: string; avatarUrl: string | null; branchId: string | null };

/** `entries`: neueste zuerst. Verborgene Beiträge tragen nur den Namen des Profils, Erzähltes keinen Charakter. */
export function lastOwnWriter(entries: ReminderEntry[], userId: string, ownMasks: { id: string; label: string }[]): ReminderWriter | null {
  for (const e of entries) {
    if (e.kind === "chapter") continue;
    if (e.mask_id) {
      const mask = ownMasks.find((m) => m.id === e.mask_id);
      if (mask) return { name: mask.label, avatarUrl: null, branchId: e.branch_id };
      continue;
    }
    if (e.character?.owner_id !== userId) continue;
    if (e.kind === "narrator") return { name: "Erzähler:in", avatarUrl: null, branchId: e.branch_id };
    return { name: e.character.name, avatarUrl: e.character.avatar_url, branchId: e.branch_id };
  }
  return null;
}
