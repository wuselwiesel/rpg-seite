// Stränge: Abzweigungen innerhalb einer Szene (supabase/migration_scene_branches.sql). Beiträge ohne Strang gehören zum Hauptstrang.
export type SceneBranch = { id: string; name: string; color: string; from_entry_id?: string | null };

export const BRANCH_NAME_MAX = 40;
export const BRANCH_COLORS = ["#3b82f6", "#22c55e", "#f97316", "#a855f7", "#ec4899", "#14b8a6", "#d4a017", "#ef4444"] as const;

// Der erste Strang (Beiträge ohne Strang) heißt standardmäßig so; die Besitzer:in der Szene kann ihn umbenennen (story_posts.main_branch_name)
export const MAIN_BRANCH_DEFAULT = "Haupthandlung";
