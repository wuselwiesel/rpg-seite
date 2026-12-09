// Wiki-Seiten zu Zaubern: jeder Zauber hat eine Seite im Ordner „Magie“ (Kurztext, Wirkung, Anwendung, Preis und Grenzen).
// Der Kurztext der Seite ist auch das „i“ im Charakterbogen. Rein und ohne Datenbank; angelegt wird in app/wiki/spell-actions.ts.
import { LEVEL_LABELS, branchOf, spellCost, spellHasPrice, type SpellLevel, type SpellTemplate } from "@/lib/magic";

export const SPELL_FOLDER_NAME = "Magie";
// Schlagwort, an dem Zauber-Seiten erkannt werden (unabhängig davon, wohin man sie verschiebt)
export const SPELL_TAG = "zauber";

export type SpellInfo = {
  // Ein bis zwei Sätze: was der Zauber tut (steht im „i“ im Bogen)
  lead: string;
  wirkung: string;
  anwendung: string;
  grenzen: string;
};

// Beschreibungen der Standard-Zauber, in eigenen Worten und für das Spiel gedacht
export const DEFAULT_SPELL_INFO: Record<string, SpellInfo> = {
  Ortungszauber: {
    lead: "Findet eine Person oder einen Gegenstand mithilfe eines persönlichen Stücks, etwa Blut, Haar oder Schmuck, und zeigt den Weg auf einer Karte.",
    wirkung: "Die Hexe spricht den Zauber über eine Karte und etwas, das dem Gesuchten gehört. Ein Licht, Wasser oder Blut zeigt, wo es sich gerade befindet.",
    anwendung: "Zum Aufspüren Vermisster, Flüchtender oder gestohlener Dinge. Das Gesuchte muss sich in erreichbarer Entfernung befinden und darf nicht verborgen sein.",
    grenzen: "Tarnzauber, Grenzzauber und Entfernung können die Suche blockieren. Er zeigt nur den Ort, nicht den Zustand der Person.",
  },
  Tarnzauber: {
    lead: "Verbirgt einen Ort, eine Person oder einen Gegenstand vor Ortungszaubern und magischen Blicken.",
    wirkung: "Ein Siegel legt einen Schleier über das Verborgene. Wer sucht, sieht an dieser Stelle nichts Auffälliges, und Ortungen laufen ins Leere.",
    anwendung: "Zum Schutz von Verstecken, Verbündeten oder Zauberbüchern. Das Siegel hält, solange die Hexe es aufrechterhält oder nichts es bricht.",
    grenzen: "Eine stärkere Hexe kann den Schleier durchbrechen. Wer hineinläuft, bemerkt trotzdem etwas Seltsames.",
  },
  Vertreibungszauber: {
    lead: "Treibt unerwünschte Geister, Wesen oder Einflüsse aus einem Menschen oder von einem Ort.",
    wirkung: "Die Hexe zieht einen Kreis aus Salz oder Kräutern und spricht die Worte. Was nicht hierher gehört, wird hinausgedrängt.",
    anwendung: "Bei Spuk, einer Besessenheit oder fremdem Zauber, der auf einem Ort liegt. Je stärker das Wesen, desto länger dauert es.",
    grenzen: "Ein starker Geist kann zurückkehren. Der Zauber verlangt Ruhe und Vorbereitung, im Kampf hilft er wenig.",
  },
  Grenzzauber: {
    lead: "Zieht eine unsichtbare Grenze um ein Haus oder Grundstück, die bestimmte Wesen nicht überschreiten können.",
    wirkung: "Die Grenze hält jene fern, die die Hexe beim Wirken festlegt. Wer drin ist, kann sie ungehindert verlassen und betreten.",
    anwendung: "Zum dauerhaften Schutz eines Ortes oder zum Einsperren. Sie braucht einen festen Verankerungspunkt und wird mit der Zeit schwächer.",
    grenzen: "Wer eingeladen wird, kommt hinein. Eine zerstörte Verankerung oder eine stärkere Hexe kann die Grenze brechen.",
  },
  Verbindungszauber: {
    lead: "Bindet das Schicksal zweier Wesen oder eines Wesens und eines Gegenstands aneinander.",
    wirkung: "Was dem einen geschieht, trifft auch das andere, oder ein Gegenstand wirkt nur mit dem Gebundenen. Die Bindung braucht ein persönliches Stück beider Seiten.",
    anwendung: "Zum Schutz, zum Weitergeben von Kraft oder als Druckmittel. Sie lässt sich nur mit Mühe wieder lösen.",
    grenzen: "Die Hexe trägt Mitverantwortung für die Bindung. Wird sie gebrochen, trifft der Rückschlag beide Seiten.",
  },
  "Tageslichtring verzaubern": {
    lead: "Verzaubert einen Ring, der seinen Träger vor Sonnenlicht schützt.",
    wirkung: "Die Hexe bindet den Schutz an ein Schmuckstück. Wer es trägt, hält Tageslicht aus, das ihm sonst schaden würde.",
    anwendung: "Für Vampire und Wesen mit Lichtschwäche. Der Ring muss getragen werden, und die Hexe braucht Zeit und Material.",
    grenzen: "Geht der Ring verloren oder wird er zerstört, endet der Schutz sofort. Der Zauber verlangt einen hohen Preis von der Hexe.",
  },
  "Feuer entfachen": {
    lead: "Lässt ohne Zündstoff Flammen entstehen, an einer Stelle, die die Hexe wählt.",
    wirkung: "Ein Funke, eine Kerze oder ein ganzes Feuer: Die Hexe ruft Flammen aus dem Nichts, solange sie sie im Blick behält.",
    anwendung: "Zum Anzünden, Ablenken oder als Waffe. Größere Feuer kosten mehr Kraft und lassen sich schwerer lenken.",
    grenzen: "Außer Kontrolle geratenes Feuer verletzt auch Freunde. Bei Regen oder Wasser in der Nähe wird es schwächer.",
  },
  Telekinese: {
    lead: "Bewegt Dinge oder Wesen allein durch den Willen der Hexe.",
    wirkung: "Die Hexe hebt, stößt oder zieht Gegenstände durch den Raum. Mit mehr Kraft lassen sich auch Menschen werfen.",
    anwendung: "Zum Öffnen von Türen aus der Ferne, zum Entwaffnen oder als Angriff. Sie muss das Ziel sehen können.",
    grenzen: "Schwere Lasten erschöpfen schnell. Wer sich festhält oder stärker ist, entzieht sich dem Zugriff.",
  },
  "Schmerzen zufügen": {
    lead: "Löst bei einem Ziel in Sichtweite heftige Schmerzen aus, ohne es zu berühren.",
    wirkung: "Die Hexe richtet ihren Willen auf das Ziel. Es krümmt sich vor Schmerz, solange sie sich konzentriert.",
    anwendung: "Zum Verhören, zur Abwehr oder als Warnung. Das Ziel muss in Sichtweite sein, und die Hexe darf nicht unterbrochen werden.",
    grenzen: "Der Zauber hinterlässt keine Wunden, aber Spuren im Geist der Hexe. Wer sie ablenkt oder trifft, unterbricht ihn sofort.",
  },
  Austrocknen: {
    lead: "Entzieht einem Körper die Feuchtigkeit, bis er schwach und mumifiziert zurückbleibt.",
    wirkung: "Die Hexe lässt den Körper des Ziels von innen verdorren. Der Zauber wirkt langsam und ist kaum aufzuhalten.",
    anwendung: "Als schwere Strafe oder letzter Ausweg gegen Wesen, die sonst nicht zu besiegen sind. Das Ziel muss in Sichtweite sein.",
    grenzen: "Ein Zauber, der tötet, fordert einen hohen Preis. Das Ziel kann sich retten, wenn es die Hexe stört.",
  },
  Aneurysma: {
    lead: "Lässt im Kopf des Ziels ein Gefäß platzen und setzt es auf der Stelle außer Gefecht.",
    wirkung: "Der Schlag trifft ohne Berührung und ohne Vorwarnung. Das Ziel bricht zusammen und ist bewusstlos oder tot.",
    anwendung: "Nur für den Notfall und gegen einzelne Ziele, die die Hexe sehen kann. Er gilt als Zeichen höchster Macht und Rücksichtslosigkeit.",
    grenzen: "Der Preis ist hoch: Blutungen, Schwäche oder ein Zeichen an der Hexe. Wer ihn einsetzt, macht sich Feinde.",
  },
  "Geister rufen": {
    lead: "Ruft Geister Verstorbener herbei, die der Hexe kurz antworten oder helfen.",
    wirkung: "Ein Kreis, eine Kerze und ein Name: Die Hexe öffnet ein Fenster zu den Toten. Der Geist erscheint als Stimme, Schatten oder Gestalt.",
    anwendung: "Für Fragen an Verstorbene, zur Warnung oder zum Aufspüren von Hinweisen. Mit etwas, das dem Toten gehörte, gelingt es leichter.",
    grenzen: "Geister antworten, was sie wollen, und müssen nicht freundlich sein. Wer sie ruft, muss sie auch wieder gehen lassen.",
  },
  "Kontakt zur Anderen Seite": {
    lead: "Öffnet eine Verbindung zur Anderen Seite, dem Ort, an dem übernatürliche Wesen nach dem Tod landen.",
    wirkung: "Die Hexe tritt in Kontakt mit Wesen jenseits der Grenze und kann Nachrichten übermitteln oder empfangen.",
    anwendung: "Zum Gespräch mit Verstorbenen oder zum Beschaffen von Wissen, das nur dort zu finden ist. Sie braucht starke Konzentration und einen sicheren Ort.",
    grenzen: "Die Verbindung zehrt an der Kraft der Hexe. Was von drüben kommt, ist nicht immer ehrlich oder ungefährlich.",
  },
  Totenbeschwörung: {
    lead: "Holt einen Toten zurück ins Leben oder hält ihn in einem Zwischenzustand, auf Kosten der Natur.",
    wirkung: "Die Hexe stellt die Verbindung zwischen Körper und Geist wieder her oder zwingt einen Verstorbenen in die Welt der Lebenden.",
    anwendung: "Nur in äußersten Fällen und mit viel Zeit und Vorbereitung. Er gehört zur dunklen Magie und bringt das Gleichgewicht ins Wanken.",
    grenzen: "Die Natur verlangt einen Ausgleich, oft ein Leben. Was zurückkehrt, ist selten dasselbe wie zuvor.",
  },
};

export const spellInfoFor = (name: string): SpellInfo | null => DEFAULT_SPELL_INFO[name.trim()] ?? null;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export type SpellPageInput = { title: string; lead: string | null; content: string; fields: { icon: string; title: string; text: string }[]; tags: string[] };

// Aufbau einer neuen Wiki-Seite für einen Zauber. Bei Standard-Zaubern mit Text, bei eigenen mit leeren Abschnitten zum Ausfüllen.
export function spellPage(spell: Pick<SpellTemplate, "name" | "branch" | "level">): SpellPageInput {
  const info = spellInfoFor(spell.name);
  const level = spell.level as SpellLevel;
  const section = (heading: string, text: string | undefined) => `<h2>${esc(heading)}</h2><p>${text ? esc(text) : ""}</p>`;
  return {
    title: spell.name.trim(),
    lead: info?.lead ?? null,
    content: [section("Wirkung", info?.wirkung), section("Anwendung", info?.anwendung), section("Preis und Grenzen", info?.grenzen)].join(""),
    fields: [
      { icon: "✨", title: "Zweig", text: branchOf(spell.branch)?.name ?? spell.branch },
      { icon: "⭐", title: "Stufe", text: `${level} · ${LEVEL_LABELS[level]}` },
      { icon: "🔮", title: "Kosten", text: `${spellCost(level)} Magiekraft${spellHasPrice(level, spell.branch) ? ", dazu ein Preis" : ""}` },
    ],
    tags: [SPELL_TAG],
  };
}
