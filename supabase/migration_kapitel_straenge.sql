-- Abzweigpunkt eines Strangs (der Beitrag, an dem er abzweigt) und Zusammenfassungen je Strang an einer Kapitel-Marke ({"<Strang-ID>": "Text"}).
alter table public.scene_branches add column if not exists from_entry_id uuid references public.story_entries (id) on delete set null;
alter table public.story_entries add column if not exists chapter_branch_summaries jsonb check (chapter_branch_summaries is null or (jsonb_typeof(chapter_branch_summaries) = 'object' and octet_length(chapter_branch_summaries::text) <= 8000));
