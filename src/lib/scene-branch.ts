// Stränge: Abzweigungen innerhalb einer Szene (supabase/migration_scene_branches.sql). Beiträge ohne Strang gehören zum Hauptstrang.
export type SceneBranch = { id: string; name: string; color: string };

export const BRANCH_NAME_MAX = 40;
export const BRANCH_COLORS = ["#3b82f6", "#22c55e", "#f97316", "#a855f7", "#ec4899", "#14b8a6", "#d4a017", "#ef4444"] as const;
