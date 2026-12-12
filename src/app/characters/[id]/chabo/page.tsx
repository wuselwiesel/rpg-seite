import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getBloodMasters, getBoundCharacters } from "@/lib/bound-characters";
import { getCharacterSheet } from "@/lib/character-sheet-data";
import { getWorldTalents } from "@/lib/world-talents";
import { getWorldNatures } from "@/lib/world-natures";
import { getWorldSpells } from "@/lib/world-spells";
import { CharacterGallery } from "@/components/character-gallery";
import { CharacterScenesTimeline } from "@/components/character-scenes-timeline";
import { getMentionableCharacters, getOwnCharacters, getOwnNpcs, getWorldNpcs } from "@/lib/active-character";
import { getCharacterAccess } from "@/lib/npc-data";
import { NpcBadge } from "@/components/npc-badge";
import { ChaboSwitcher } from "@/components/chabo/chabo-switcher";
import { fetchRandomLists } from "@/lib/random-lists";
import { Chabo } from "@/components/chabo/chabo";
import { PdfButton } from "@/components/pdf-button";
import { FaceclaimButton } from "@/components/faceclaim-button";
import { getFaceclaim } from "@/lib/faceclaim-data";
import { getWorldChoiceLists } from "@/lib/choice-lists-data";
import { choiceEntries } from "@/lib/choice-lists";
import { getWorldDiceEnabled } from "@/lib/world-dice";

export const metadata = { title: "Charakterbogen" };

export default async function ChaboPage({ params }: PageProps<"/characters/[id]/chabo">) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: character } = await supabase
    .from("characters")
    .select("id, name, owner_id, world_id, sheet_url, is_npc, choices, avatar_url")
    .eq("id", id)
    .maybeSingle<{ id: string; name: string; owner_id: string; world_id: string; sheet_url: string | null; is_npc: boolean; avatar_url: string | null; choices: Record<string, string> | null }>();
  if (!character) notFound();

  // Bearbeiten und Geheimes: Besitzer:in, bei NPCs auch die Welt-Besitzerin
  const isOwn = (await getCharacterAccess(character, user.id)).canEdit;
  const [sheet, mentionCharacters, ownChars, ownNpcs, worldNpcs, randomLists] = await Promise.all([
    getCharacterSheet(id, isOwn),
    getMentionableCharacters(user.id, character.world_id),
    getOwnCharacters(user.id, character.world_id),
    getOwnNpcs(user.id, character.world_id),
    getWorldNpcs(character.world_id),
    isOwn ? fetchRandomLists(supabase, character.world_id) : Promise.resolve(undefined),
  ]);
  // Ohne ausgefüllten ChaBo gibt es für andere nichts zu sehen: dann zum Profil (Links aus Szenen führen hierher)
  if (!isOwn && !sheet) redirect(`/characters/${character.id}`);
  // ChaBo-Wechsler: eigene Charaktere, darunter getrennt die NPCs (eigene zuerst, dann die übrigen der Welt)
  const ownNpcIds = new Set(ownNpcs.map((n) => n.id));
  const switcherNpcs = [...ownNpcs, ...worldNpcs.filter((n) => !ownNpcIds.has(n.id))];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/characters/${id}`} className="flex w-fit items-center gap-1 text-sm text-muted transition hover:text-fg">
          <ChevronLeft className="h-4 w-4" strokeWidth={2} />
          Zum Profil
        </Link>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          {isOwn && <FaceclaimButton characterId={id} initial={await getFaceclaim(supabase, id, user.id)} />}
          <PdfButton />
          {character.is_npc && <NpcBadge />}
          <ChaboSwitcher currentId={id} characters={ownChars.map((c) => ({ id: c.id, name: c.name }))} npcs={switcherNpcs.map((c) => ({ id: c.id, name: c.name }))} />
        </div>
      </div>
      <Chabo key={id} diceEnabled={await getWorldDiceEnabled(character.world_id)} talentDefs={await getWorldTalents(character.world_id)} natureDefs={await getWorldNatures(character.world_id)} spellTemplates={await getWorldSpells(character.world_id)} characterId={id} characterName={character.name} profileImageUrl={character.avatar_url} initial={sheet} editable={isOwn} legacyUrl={isOwn ? character.sheet_url : null} choices={choiceEntries(character.choices, await getWorldChoiceLists(character.world_id).catch(() => []))} mentionCharacters={mentionCharacters} boundCharacters={await getBoundCharacters(supabase, id)} bloodMasters={await getBloodMasters(supabase, character.world_id)} randomLists={randomLists} />
      <CharacterGallery characterId={id} canEdit={isOwn} />
      <CharacterScenesTimeline characterId={id} isOwn={isOwn} />
    </div>
  );
}
