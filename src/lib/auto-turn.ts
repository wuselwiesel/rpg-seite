import { maskKey } from "./scene-mask";

// „Danach dran: automatisch (zuletzt Schreibende:r)“: Wer hat vor der schreibenden Person zuletzt geschrieben?
// Erzähler:in-Beiträge und Kapitel zählen nicht. Es zählt der Strang, in dem geschrieben wird (null = Hauptstrang);
// nur wenn dort sonst niemand geschrieben hat, schaut die Wahl in die ganze Szene.

export type TurnEntry = {
  character_id: string | null;
  mask_id: string | null;
  created_at: string;
  kind: string | null;
  branch_id: string | null;
};

export type TurnPost = { character_id: string; created_at: string; narrator: boolean | null };

function newestOther(
  post: TurnPost | null,
  entries: TurnEntry[],
  skip: Set<string>,
  branchId: string | null | "all",
): string | null {
  const lastActive = new Map<string, number>();
  // Die erste Nachricht der Szene gehört zum Hauptstrang
  if (post && !post.narrator && (branchId === "all" || branchId === null)) lastActive.set(post.character_id, new Date(post.created_at).getTime());
  for (const e of entries) {
    if (e.kind === "narrator" || e.kind === "chapter") continue;
    if (branchId !== "all" && (e.branch_id ?? null) !== branchId) continue;
    const t = new Date(e.created_at).getTime();
    const key = e.character_id ?? (e.mask_id ? maskKey(e.mask_id) : null);
    if (!key) continue;
    if (t > (lastActive.get(key) ?? 0)) lastActive.set(key, t);
  }
  for (const id of skip) lastActive.delete(id);
  let best: string | null = null;
  let newest = -Infinity;
  for (const [id, t] of lastActive) {
    if (t > newest) {
      newest = t;
      best = id;
    }
  }
  return best;
}

/** `skip`: die Schreibenden selbst (auch weitere eigene Charaktere derselben Nachricht). */
export function autoNextTurn(post: TurnPost | null, entries: TurnEntry[], skip: string[], branchId: string | null): string | null {
  const skipSet = new Set(skip);
  return newestOther(post, entries, skipSet, branchId) ?? newestOther(post, entries, skipSet, "all");
}
