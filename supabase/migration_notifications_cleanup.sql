-- Wird ein Beitrag oder eine Szene gelöscht, verschwinden auch die Benachrichtigungen dazu
-- (sonst führen sie in der Glocke auf eine „Seite nicht gefunden“).

create or replace function public.delete_notifications_of_target()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_path text := tg_argv[0] || old.id::text;
begin
  delete from public.notifications where link = v_path or link like v_path || '?%' or link like v_path || '#%';
  return old;
end;
$$;

drop trigger if exists posts_delete_notifications on public.posts;
create trigger posts_delete_notifications after delete on public.posts
  for each row execute function public.delete_notifications_of_target('/posts/');

drop trigger if exists story_posts_delete_notifications on public.story_posts;
create trigger story_posts_delete_notifications after delete on public.story_posts
  for each row execute function public.delete_notifications_of_target('/story/');

-- Bereits verwaiste Meldungen einmalig aufräumen
delete from public.notifications n
where n.link ~ '^/posts/[0-9a-f-]{36}'
  and not exists (select 1 from public.posts p where p.id = substring(n.link from '^/posts/([0-9a-f-]{36})')::uuid);
delete from public.notifications n
where n.link ~ '^/story/[0-9a-f-]{36}'
  and not exists (select 1 from public.story_posts s where s.id = substring(n.link from '^/story/([0-9a-f-]{36})')::uuid);
