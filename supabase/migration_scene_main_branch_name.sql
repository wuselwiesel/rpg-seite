-- Name des Hauptstrangs je Szene (leer = Standardname „Haupthandlung“); ändern darf, wer die Szene ohnehin ändern darf (RLS von story_posts).
alter table public.story_posts add column if not exists main_branch_name text check (main_branch_name is null or length(btrim(main_branch_name)) between 1 and 40);
