// Preis eines Zaubers: wird bei jedem Wurf neu per Zufall aus einer festen Liste gezogen und steht im Eintrag.
// Die Sätze nennen keine Person („Zittrige Hände …“), damit sie zu jedem Charakter passen.
import { spellHasPrice } from "@/lib/magic";

// Stufe 3: spürbar, aber schnell vorbei
export const PRICES_MILD: string[] = [
  "Nasenbluten, das erst nach Minuten aufhört",
  "Zittrige Hände für den Rest der Szene",
  "Kopfschmerz wie ein Messer hinter den Augen",
  "Eiskalte Finger, die sich nicht aufwärmen lassen",
  "Friert, bis etwas Warmes getrunken wird",
  "Verliert ein Stück Erinnerung an den heutigen Tag",
  "Schwindel und Ohrensausen",
  "Die Stimme versagt und bleibt heiser",
  "Pflanzen in der Nähe welken, oder Lichter flackern und gehen aus",
  "Ein kleiner Gegenstand, den man bei sich trägt, zerbricht oder verbrennt",
  "Heißhunger oder großer Durst, an nichts anderes ist zu denken",
  "Herzrasen und schweißnasse Hände für eine Weile",
  "Sieht für einen Moment Doppelbilder oder Lichtpunkte",
  "Alle Uhren in der Nähe gehen kurz falsch oder bleiben stehen",
  "Tiere in der Nähe werden unruhig und halten Abstand",
  "Ein Glas oder eine Tasse in der Nähe springt",
  "Eine Lampe in der Nähe platzt oder brennt durch",
  "Türen und Fenster schlagen von selbst zu",
  "Ein kalter Windstoß fegt durch den Raum und wirft Kleinigkeiten um",
  "Essen und Getränke in der Nähe verderben, Milch wird sauer",
  "Funken springen aus Steckdosen und Kabeln",
  "Ein Handy, Radio oder anderes Gerät in der Nähe fällt aus",
  "Wasser in der Nähe fängt an zu brodeln oder gefriert an der Oberfläche",
  "Feine Risse laufen durch Glas oder einen Spiegel in der Nähe",
];

// Stufe 4: schwer, mit Folgen im Spiel
export const PRICES_HEAVY: string[] = [
  "Wird kurz ohnmächtig oder ist sehr benommen",
  "Geschwächt bis zur nächsten Ruhepause (Erschwernis auf körperliche Würfe)",
  "Ein sichtbares Zeichen bleibt: ergraute Haarsträhne, schwarze Äderchen oder ein Mal auf der Haut",
  "Jemand Nahestehendes spürt den Zauber und leidet mit",
  "Das Geflecht der Magie reißt: Ein anderer Zauber geht für heute nicht mehr",
  "Vergisst eine Erinnerung an eine nahestehende Person",
  "Hustet oder erbricht Blut",
  "Die Magie versagt für den Rest der Szene vollständig, keine weiteren Zauber",
  "Verliert für einen Tag einen Sinn: nichts hören, nichts sehen oder nichts schmecken",
  "Ein Tag oder eine Stunde fehlt in der Erinnerung",
  "In der Umgebung geht etwas kaputt: Glas springt, ein Fenster platzt, eine Pflanze stirbt",
  "Alle Lichter in der Umgebung gehen aus, der Strom fällt aus",
  "Ein Regal kracht herunter oder ein Möbelstück bricht",
  "Ein kleines Feuer bricht in der Nähe aus",
  "Ein Riss zieht sich durch Wand, Decke oder Boden",
  "Eine Wasserleitung platzt oder ein Rohr springt",
  "Der Boden bebt kurz, Gegenstände fallen herunter",
  "Ein Gewitter bricht los: Blitz und Donnerschlag ohne Grund",
  "Alle Fenster im Raum bersten",
  "Ein Auto oder Fahrzeug in der Nähe springt nicht mehr an oder bleibt liegen",
  "Ein Baum in der Nähe splittert oder stürzt um",
  "Ein Albtraum bei der nächsten Rast kostet die Erholung",
];

// Stufe 4 bei Misserfolg: richtig schwer, mit bleibenden Folgen oder Schäden um den Charakter herum
export const PRICES_SEVERE: string[] = [
  // Körper
  "Bricht zusammen und kann für die ganze Szene nicht mehr aufstehen",
  "Ein Knochen bricht, oder ein Gelenk springt heraus",
  "Starker Blutverlust: Schwäche und Schwindel, bis die Wunde versorgt wird",
  "Verbrennungen auf der Haut, wo der Zauber gewirkt hat",
  "Ein Anfall: Krampf, Zucken und Bewusstlosigkeit für mehrere Minuten",
  "Hoher Fieberschub, der Tage nachhallt",
  "Erblindet oder ertaubt für die ganze Szene",
  // Erinnerung und Geist
  "Verliert eine ganze Woche aus der Erinnerung",
  "Kann ein bestimmtes Talent einen Tag lang nicht einsetzen",
  "Ein schwerer Zusammenbruch: Panik und Weinkrampf, nicht ansprechbar",
  "Verliert das Gefühl für Zeit und Ort und weiß kurz nicht mehr, wo es ist",
  // Umgebung
  "Ein Gebäude oder Raum wird beschädigt: Wände reißen, die Decke senkt sich",
  "Ein starkes Feuer breitet sich aus und muss gelöscht werden",
  "Eine Explosion in der Nähe (Gas, Heizung, Gerät) wirft alle zu Boden",
  "Eine Brücke, Treppe oder ein Balkon bricht unter jemandem",
  "Ein Fahrzeug in der Nähe hat plötzlich einen Unfall",
  "Ein Sturm, Hagel oder Erdbeben trifft den ganzen Ort",
  "Ein großer Baum stürzt auf Haus oder Straße",
  "Alle Fensterscheiben, Spiegel und Gläser im Umkreis zerspringen gleichzeitig",
  "Das Wasser tritt über: Rohrbruch, Überschwemmung im Keller",
  "Ein Stromschlag springt auf Personen in der Nähe über",
  // Menschen in der Nähe
  "Jemand Unbeteiligtes in der Nähe wird verletzt (Schnitt, Prellung, Schock)",
  "Jemand Nahestehendes bricht zusammen oder wird ohnmächtig",
  "Mehrere Menschen in der Nähe werden krank oder schwindlig",
  "Tiere in der Nähe sterben oder fliehen in Panik",
  // Magie
  "Der Zauber wirkt, aber falsch oder gegen das Ziel",
  "Die Wirkung springt auf jemand anderen in der Nähe über",
  "Der Zauber verselbständigt sich und lässt sich nicht beenden, bis er ausbrennt",
  "Die Magie schlägt zurück: eine kleine Explosion oder eine Druckwelle",
  // Dauerhafte Spur
  "Eine Narbe, die nicht mehr verschwindet",
  "Ein Gegenstand von Wert oder Bedeutung geht für immer verloren",
  "Haare werden weiß oder fallen aus",
  "Eine Wunde, die nie ganz heilt und gelegentlich schmerzt",
];

// Dunkle Magie: kostet immer einen Preis, auch bei kleinen Zaubern
export const PRICES_DARK: string[] = [
  "Eine Kälte breitet sich aus, die Gefühle abstumpft",
  "Kurz sind Verstorbene zu sehen oder zu hören, die beobachten",
  "Fieber, Schüttelfrost und schwarze Ringe um die Augen",
  "Schuld oder Leere bleiben, bis sie ausgesprochen werden",
  "Tiere und Kinder weichen zurück",
  "Alle Pflanzen im Raum sterben ab",
  "Alle Lichter verlöschen und lassen sich lange nicht mehr entzünden",
  "Raureif überzieht Fenster und Wände, obwohl es warm ist",
  "Dunkle Flecken breiten sich an Wänden und Decke aus",
  "Ein toter Vogel liegt plötzlich vor der Tür",
  "Etwas im Raum zerspringt oder verbrennt, ohne dass jemand es berührt hat",
];

// Wie schwer der Preis ist: 0 nur dunkel (Stufe 1 und 2), 1 leicht (Stufe 3), 2 schwer (Stufe 4), 3 richtig schwer (Misserfolg bei Stufe 4)
const tierOf = (level: number): number => (level <= 2 ? 0 : level === 3 ? 1 : 2);

function pool(tier: number, dark: boolean): string[] {
  const base = tier === 0 ? [] : tier === 1 ? PRICES_MILD : tier === 2 ? PRICES_HEAVY : PRICES_SEVERE;
  return dark ? [...PRICES_DARK, ...base] : base;
}

// Zieht den Preis zu einem Wurf; null, wenn der Zauber keinen verlangt.
// Bei Misserfolg eine Stufe härter, bei einem Stufe-4-Zauber richtig schwer.
export function drawPrice(params: { level: number; branch: string; failed: boolean }, random: () => number = Math.random): string | null {
  const dark = params.branch === "dunkel";
  if (!spellHasPrice(params.level, params.branch)) return null;
  const tier = tierOf(params.level) + (params.failed ? 1 : 0);
  const list = pool(Math.min(3, tier), dark);
  if (list.length === 0) return null;
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
}
