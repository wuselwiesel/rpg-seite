-- Kampf mit fester Abwehr: Nur wer angreift, würfelt, und der Treffer steht sofort fest. Die Zustände des Ziels darf der Angreifer
-- nicht selbst schreiben (RLS), deshalb trägt diese Funktion „Verletzt“ ein. Nur für den eigenen, eben gewürfelten Angriff.
-- Die Stufen (combat_attacks.stages) rechnet der Server, Regeln: src/lib/combat.ts.
-- Rückgabe: neue Stufe von „Verletzt“ beim Ziel, „kampfunfaehig“ oder null (nichts geändert)
create or replace function public.combat_strike(p_entry uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.combat_attacks;
  steps text[] := array['leicht', 'mittel', 'stark', 'sehr_stark'];
  cur text;
  idx integer;
begin
  select * into a from public.combat_attacks where entry_id = p_entry for update;
  if not found or a.status <> 'open' or a.created_at < now() - interval '2 minutes' then return null; end if;
  if not exists (select 1 from public.characters c
      join public.story_posts s on s.id = a.story_post_id
      join public.characters t on t.id = a.target_id and t.world_id = s.world_id
      join public.story_entries e on e.id = a.entry_id and e.character_id = a.attacker_id and e.story_post_id = a.story_post_id and e.combat_kind = 'attack'
      where c.id = a.attacker_id and c.world_id = s.world_id and public.is_world_member(s.world_id)
        and (c.owner_id = auth.uid() or (c.is_npc and public.is_world_admin(s.world_id)))) then
    raise exception 'Nur wer angreift, darf den Treffer eintragen.';
  end if;
  update public.combat_rests set status = 'broken', resolved_at = now() where character_id = a.target_id and status = 'open';
  select level into cur from public.character_conditions where character_id = a.target_id and condition_id = 'verletzt';
  idx := coalesce(array_position(steps, cur), 0) + a.stages;
  insert into public.character_conditions (character_id, condition_id, level) values (a.target_id, 'verletzt', steps[least(idx, 4)])
    on conflict (character_id, condition_id) do update set level = excluded.level;
  if idx > 4 then
    insert into public.character_conditions (character_id, condition_id, level) values (a.target_id, 'kampfunfaehig', 'leicht')
      on conflict (character_id, condition_id) do nothing;
  end if;
  update public.combat_attacks set status = 'hit', dealt = a.stages, resolved_at = now() where entry_id = p_entry;
  return case when idx > 4 then 'kampfunfaehig' else steps[idx] end;
end;
$$;
revoke all on function public.combat_strike(uuid) from public, anon;
grant execute on function public.combat_strike(uuid) to authenticated;
