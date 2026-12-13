// Offene Glückspunkte eines eigenen Charakters in einer Szene. Kommt aus der Datenbank, nicht aus dem
// Würfelformular: So bleibt das Angebot beim Reiterwechsel und nach dem Neuladen stehen.
export type LuckOffer = {
  // Glückspunkte, die in dieser Szene noch übrig sind
  luck: number;
  luckMax: number;
  // Jüngster Treffer gegen den Charakter: Der Angriff lässt sich einmal neu würfeln
  hit: { entryId: string; attackerName: string } | null;
  // Jüngster eigener Wurf, wenn er misslungen ist und danach noch kein eigener Beitrag kam
  roll: {
    entryId: string;
    label: string;
    statName: string | null;
    value: number | null;
    die: number;
    targetCharacterId: string | null;
    special: "pflock" | "jagdgesicht" | null;
  } | null;
};
