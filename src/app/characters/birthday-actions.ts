"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { emptySheet, MAX_PERSONAL_FIELDS, parseSecrets } from "@/lib/sheet-rules";
import { BIRTHDAY_LABEL, formatBirthday, isBirthdayLabel } from "@/lib/story-calendar";
import { loadWikiCalendar } from "@/lib/wiki-calendar-data";

const DENIED = "Den Geburtstag darf nur die Besitzer:in des Charakters eintragen.";

// Der Geburtstag ist die Angabe „Geburtstag“ im ChaBo; hier wird nur diese Zeile geändert. month null = entfernen.
// Wer darf, regelt die Datenbank (wie beim ChaBo).
export async function setBirthday(characterId: string, month: number | null, day: number | null): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Nicht angemeldet.";
  const { data: character } = await supabase.from("characters").select("world_id").eq("id", characterId).maybeSingle<{ world_id: string }>();
  if (!character) return "Charakter nicht gefunden.";
  const calendar = await loadWikiCalendar(character.world_id);
  let value: string | null = null;
  if (month !== null) {
    const length = calendar.months[month - 1]?.days;
    if (!length || day === null || !Number.isInteger(day) || day < 1 || day > length) return "Diesen Tag gibt es im Kalender der Welt nicht.";
    value = formatBirthday(calendar, { month, day });
  }

  const [{ data: sheet, error: readError }, { data: secret }] = await Promise.all([
    supabase.from("character_sheets").select("data").eq("character_id", characterId).maybeSingle<{ data: Record<string, unknown> }>(),
    supabase.from("character_sheet_secrets").select("data").eq("character_id", characterId).maybeSingle<{ data: unknown }>(),
  ]);
  if (readError) return "Der ChaBo konnte nicht gelesen werden.";
  if (parseSecrets(secret?.data).personalFields.some((f) => isBirthdayLabel(f.label))) return "Der Geburtstag steht im ChaBo als geheim. Ändere ihn dort.";

  const data: Record<string, unknown> = sheet?.data ?? { ...emptySheet() };
  const fields = Array.isArray(data.personalFields) ? (data.personalFields as { label?: string; value?: string }[]) : emptySheet().personalFields;
  const index = fields.findIndex((f) => isBirthdayLabel(String(f.label ?? "")));
  if (index < 0 && value === null) return null;
  if (index < 0 && fields.length >= MAX_PERSONAL_FIELDS) return "Im ChaBo ist keine Angabe mehr frei.";
  const next = [...fields];
  if (value === null) next.splice(index, 1);
  else if (index < 0) next.push({ label: BIRTHDAY_LABEL, value });
  else next[index] = { ...next[index], value };

  const { data: row, error } = await supabase
    .from("character_sheets")
    .upsert({ character_id: characterId, data: { ...data, personalFields: next }, updated_at: new Date().toISOString() })
    .select("character_id")
    .maybeSingle();
  if (error) return error.message.includes("row-level security") ? DENIED : "Das konnte nicht gespeichert werden.";
  if (!row) return DENIED;

  revalidatePath(`/characters/${characterId}`);
  revalidatePath(`/characters/${characterId}/chabo`);
  revalidatePath(`/characters/${characterId}/edit`);
  revalidatePath("/wiki/kalender");
  return null;
}
