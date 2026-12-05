import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMentionableCharacters } from "@/lib/active-character";
import { getCharacterAccess } from "@/lib/npc-data";
import { getWorldChoiceLists } from "@/lib/choice-lists-data";
import { getWorldCharacterFields } from "@/lib/world-dice";
import { NpcToggle } from "@/components/npc-toggle";
import { ClaimableToggle } from "@/components/claimable-toggle";
import { ReleaseCharacterButton } from "@/components/release-character-button";
import type { Character } from "@/lib/types";
import { EditCharacterForm } from "./edit-character-form";
import { DeleteCharacterButton } from "./delete-character-button";
import { BirthdayForm } from "@/components/birthday-form";
import { isBirthdayLabel, parseBirthday } from "@/lib/story-calendar";
import { loadWikiCalendar } from "@/lib/wiki-calendar-data";

export const metadata = { title: "Charakter bearbeiten" };

export default async function EditCharacterPage({
  params,
}: PageProps<"/characters/[id]/edit">) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: character } = await supabase
    .from("characters")
    .select("*")
    .eq("id", id)
    .maybeSingle<Character>();

  if (!character) notFound();
  // Bearbeiten: Besitzer:in, bei NPCs auch die Welt-Besitzerin; umwandeln nur die Anleger:in
  const access = await getCharacterAccess(character, user.id);
  if (!access.canEdit) redirect(`/characters/${id}`);

  // Für Partner:in / beste:r Freund:in: eigene + Freundes-Charaktere derselben Welt, ohne sich selbst.
  const mentionable = (await getMentionableCharacters(user.id, character.world_id)).filter((c) => c.id !== character.id);
  const choiceLists = await getWorldChoiceLists(character.world_id, true);
  const fields = await getWorldCharacterFields(character.world_id);
  // Geburtstag: die Angabe „Geburtstag“ aus dem ChaBo
  const calendar = await loadWikiCalendar(character.world_id);
  const { data: sheet } = await supabase
    .from("character_sheets")
    .select("personalFields:data->personalFields")
    .eq("character_id", character.id)
    .maybeSingle<{ personalFields: { label?: string; value?: string }[] | null }>();
  const birthdayText = (sheet?.personalFields ?? []).find((f) => isBirthdayLabel(f.label ?? ""))?.value ?? "";

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <h1 className="mb-6 font-serif text-3xl text-fg">Charakter bearbeiten</h1>
      {access.canToggle && (
        <div className="mb-5">
          <NpcToggle characterId={character.id} initial={Boolean(character.is_npc)} />
        </div>
      )}
      {!character.vacant && ((character.is_npc && (access.canToggle || access.canOffer)) || (!character.is_npc && access.canToggle)) && (
        <div className="mb-5">
          <ClaimableToggle characterId={character.id} initial={Boolean(character.claimable)} />
        </div>
      )}
      <EditCharacterForm character={character} mentionableCharacters={mentionable} choiceLists={choiceLists} fateEnabled={fields.fate} houseEnabled={fields.house} quoteEnabled={fields.quote} statusEnabled={fields.status} />

      <section aria-label="Geburtstag" className="mt-8 border-t border-line pt-6">
        <h2 className="mb-1 font-serif text-xl text-fg">Geburtstag</h2>
        <p className="mb-3 text-sm text-muted">Erscheint jedes Jahr im Kalender und steht im ChaBo.</p>
        <BirthdayForm calendar={calendar} characters={[{ id: character.id, name: character.name, birthday: parseBirthday(calendar, birthdayText) }]} />
      </section>

      {access.canToggle && !character.is_npc && !access.isWorldOwner && (
        <div className="mt-8 border-t border-line pt-6">
          <ReleaseCharacterButton characterId={character.id} characterName={character.name} />
        </div>
      )}

      <div className="mt-8 border-t border-line pt-6">
        <p className="mb-3 text-sm text-muted">
          Das Löschen entfernt auch alle Beiträge, Kommentare und Story-Einträge dieses Charakters –
          unwiderruflich.
        </p>
        <DeleteCharacterButton characterId={character.id} characterName={character.name} />
      </div>
    </div>
  );
}
