"use client";

import { useActionState, useEffect, useState } from "react";
import { Baby, EyeOff } from "lucide-react";
import { SearchSelect, type SearchSelectOption } from "@/components/search-select";
import { cradleAnswer } from "@/lib/cradle";
import type { Character } from "@/lib/types";
import { createCradleRoll, type YesNoRollState } from "../actions";
import { highlightEntries } from "@/lib/scene-quote";
import { BranchField } from "./scene-branches";

const INITIAL_STATE: YesNoRollState = { error: null };

// Schicksalswiege: Verhütung wählen, dann entscheidet der Zufall, ob der schreibende Charakter (bzw. das Paar) ein Kind erwartet
export function CradleRollForm({
  storyPostId,
  worldId,
  writerId,
  ownCharacters,
  otherCharacters,
}: {
  storyPostId: string;
  worldId: string;
  writerId: string;
  ownCharacters: Character[];
  otherCharacters: Character[];
}) {
  const action = createCradleRoll.bind(null, storyPostId, worldId);
  const [state, formAction, pending] = useActionState(action, INITIAL_STATE);

  // Nach dem Würfeln zum neuen Eintrag springen und ihn hervorheben
  useEffect(() => {
    if (state.entryId) highlightEntries([state.entryId]);
  }, [state.entryId]);
  const [contraception, setContraception] = useState<"" | "ja" | "nein">("");
  const [secret, setSecret] = useState(false);
  const [vampire, setVampire] = useState(false);
  const [pregnantId, setPregnantId] = useState("");
  const option = (group: string) => (c: Character): SearchSelectOption => ({ value: c.id, label: c.name, avatar: true, avatarUrl: c.avatar_url, group });
  const options = [...ownCharacters.map(option("Meine Charaktere")), ...otherCharacters.map(option("Andere Charaktere"))];

  const choice = (value: "ja" | "nein", label: string) => (
    <label
      className={`cursor-pointer rounded-md border px-4 py-1.5 text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
        contraception === value ? "border-accent-strong bg-accent-strong font-medium text-on-accent-strong" : "border-line bg-app text-fg-soft hover:text-fg"
      }`}
    >
      <input type="radio" name="contraception" value={value} checked={contraception === value} onChange={() => setContraception(value)} className="sr-only" />
      {label}
    </label>
  );

  return (
    <form action={formAction} className="flex flex-col gap-3 rounded-xl bg-surface-2 p-4">
      <input type="hidden" name="character_id" value={writerId} />
      <BranchField />
      <p className="text-sm text-muted">Schwangerschaft: Das Schicksal entscheidet, ob ein Kind unterwegs ist.</p>
      <div className="flex max-w-xs flex-col gap-1 text-sm text-fg-soft">
        Wer könnte schwanger werden?
        <SearchSelect
          name="pregnant_character_id"
          value={pregnantId}
          onChange={setPregnantId}
          options={options}
          emptyOption="Bitte wählen"
          ariaLabel="Wer könnte schwanger werden?"
          placeholder="Charakter suchen …"
          className="rounded-md border border-line bg-app px-3 py-2 text-fg"
        />
      </div>

      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="mb-1 text-sm text-fg-soft">Verhütung</legend>
        {choice("ja", "Ja")}
        {choice("nein", "Nein")}
      </fieldset>

      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-fg-soft">
        <input type="checkbox" name="vampire" checked={vampire} onChange={(e) => setVampire(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
        Vampir
      </label>

      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-fg-soft">
        <input type="checkbox" name="secret" checked={secret} onChange={(e) => setSecret(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
        <EyeOff className="h-4 w-4" strokeWidth={2} />
        Geheim
      </label>

      {state.error && <p className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || !contraception || !pregnantId}
          className="flex items-center gap-2 rounded-md bg-accent-strong px-4 py-1.5 text-sm font-medium text-on-accent-strong transition hover:opacity-90 disabled:opacity-50"
        >
          <Baby className="h-4 w-4" strokeWidth={2} />
          {pending ? "Würfle..." : "Schicksal herausfordern"}
        </button>
        {!pending && !state.error && state.answer != null && (
          <span role="status" className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-3 py-1 text-sm font-medium text-fg">
            {state.secret && <EyeOff className="h-3.5 w-3.5" strokeWidth={2} />}
            {cradleAnswer(state.answer)}
          </span>
        )}
      </div>
    </form>
  );
}
