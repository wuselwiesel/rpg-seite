// „Bündeln“: Welcher eigene Charakter wird für den nächsten Abschnitt vorgeschlagen?
// Zuerst die zuletzt benutzten (neueste zuerst), dann die übrigen in der Reihenfolge der Liste. Vorrang hat einer, der in der Nachricht
// noch nicht vorkommt; sonst ein anderer als beim letzten Abschnitt; sonst der erste der Liste.
export function suggestBundleCharacter(own: { id: string }[], usedIds: string[], recentIds: string[]): string | null {
  if (own.length === 0) return null;
  const ownIds = own.map((c) => c.id);
  const recent = [...new Set(recentIds)].filter((id) => ownIds.includes(id));
  const order = [...recent, ...ownIds.filter((id) => !recent.includes(id))];
  const used = new Set(usedIds);
  const last = usedIds[usedIds.length - 1];
  return order.find((id) => !used.has(id)) ?? order.find((id) => id !== last) ?? ownIds[0];
}

// Zuletzt benutzte Charaktere aus Nachrichten (neueste zuerst, ohne Doppelte)
export function recentCharacterIds(entries: { character_id: string }[]): string[] {
  return [...new Set(entries.map((e) => e.character_id))];
}
