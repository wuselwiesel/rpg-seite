import { HelpShot } from "./help-shot";
import { HelpTour } from "./help-tour";

// Bilder für die Hilfe (aus der Testwelt Nebelhafen). Markierungen in Prozent der Bildgröße.

export function OverviewTour() {
  return (
    <HelpTour
      label="So ist Wortwinkel aufgebaut"
      groups={[
        {
          label: "Handy",
          views: [
            { label: "Oben und unten", shot: {
narrow: true,
src: "/hilfe/app-handy.webp",
alt: "Eine Szene am Handy mit Kopfzeile und unterer Leiste",
width: 508,
height: 1100,
marks: [
{ x: 4, y: 3.8, w: 32, h: 5.6, text: <>Als wer und in welcher Welt du gerade bist. Antippen öffnet „Du spielst“: dort wechselst du Charakter und Welt.</> },
{ x: 51.4, y: 6.6, text: <>Glocke: deine Benachrichtigungen.</> },
{ x: 62, y: 6.6, text: <>≡ öffnet die Einstellungen.</> },
{ x: 68, y: 4.2, w: 28, h: 4.8, text: <>Umschalten zwischen Ingame (Feed), Story und Redaktion.</> },
{ x: 4, y: 15.2, w: 92, h: 17.8, text: <>Uhr, Kalender, Mond und Wetter der Szene (mehr unter „Zeit, Wetter, Mond und Kalender“).</> },
{ x: 2, y: 91.2, w: 96, h: 7.4, text: <>Untere Leiste: Szenen, Welt, „+“ für alles Neue, Chats und dein Charakter.</> },
]
} },
            { label: "Schreiben", shot: {
narrow: true,
src: "/hilfe/handy-schreiben.webp",
alt: "Das Schreibfeld unter einer Szene am Handy",
width: 508,
height: 485,
marks: [
{ x: 4, y: 2.2, w: 41, h: 13, text: <>Reiter Schreiben, Würfeln und Chat.</> },
{ x: 55.1, y: 8.7, text: <>Personen-Zeichen: öffnet die Schublade mit den Charakteren und ihren Zuständen.</> },
{ x: 4, y: 17.2, w: 63, h: 8.6, text: <>Als wer du schreibst. Antippen wechselt zu einem anderen deiner Charaktere.</> },
{ x: 4, y: 28, w: 26.5, h: 9.6, text: <>Bündeln: mehrere Charaktere in einer Nachricht (mehr unter „Mehrere Charaktere in einer Nachricht“).</> },
{ x: 4, y: 80.6, w: 85, h: 10, text: <>Wer danach dran ist. „automatisch“ nimmt die Person, die zuletzt geschrieben hat.</> },
]
} },
            { label: "Charaktere und Zustände", shot: {
narrow: true,
src: "/hilfe/szene-handy.webp",
alt: "Die Schublade mit den Charakteren der Szene am Handy",
width: 508,
height: 682,
marks: [
{ x: 5, y: 8.4, w: 59, h: 19, text: <>Alle in der Szene, die gerade einen Zustand haben, mit kleinen Zeichen darunter.</> },
{ x: 3.3, y: 28.2, w: 93.4, h: 56, text: <>Antippen öffnet den Steckbrief: Ort, Verfügbarkeit, Status, Lebenskraft und Zustände. Nochmal antippen schließt ihn.</> },
{ x: 4.5, y: 92.4, w: 28, h: 4.4, text: <>Ort und Status: Verfügbarkeit und Aufenthalt für jeden deiner Charaktere setzen.</> },
{ x: 37, y: 92.4, w: 18.5, h: 4.4, text: <>+ Zustand: deinem Charakter einen Zustand geben.</> },
{ x: 93.1, y: 5.1, text: <>Schließt die Schublade.</> },
]
} },
          ],
        },
        {
          label: "Computer",
          views: [
            { label: "Szene", shot: {
src: "/hilfe/szene-computer.webp",
alt: "Eine Szene am Computer mit Seitenleiste und Spalte",
width: 800,
height: 500,
marks: [
{ x: 0.4, y: 1.6, w: 4.6, h: 36.4, text: <>Seitenleiste: Suche, Szenen, Welt, Chats, ChaBo und Notizen. Darunter Hilfe und der Knopf zum Aufklappen.</> },
{ x: 8.6, y: 4, w: 18.4, h: 5, text: <>Das Kapitel, in dem du gerade liest. Antippen zeigt alle Kapitel.</> },
{ x: 35, y: 5, w: 57.6, h: 18.4, text: <>Uhr, Kalender, Mond und Wetter der Szene.</> },
{ x: 6.4, y: 62.6, w: 20.6, h: 22.4, text: <>Alle in der Szene, die gerade einen Zustand haben, mit ihren Zuständen.</> },
{ x: 10.4, y: 88.2, w: 16.8, h: 4.6, text: <>Ort und Status setzen, Zustand geben.</> },
{ x: 7.1, y: 95.8, text: <>Blendet die Spalte aus (gilt für alle Szenen). Das Personen-Zeichen an derselben Stelle holt sie zurück.</> },
]
} },
            { label: "Steckbrief", shot: {
narrow: true,
src: "/hilfe/szene-steckbrief.webp",
alt: "Die Spalte am Computer mit geöffnetem Steckbrief",
width: 364,
height: 500,
marks: [
{ x: 19.4, y: 16.4, w: 60, h: 9.6, text: <>Angetippter Charakter. Nochmal antippen schließt den Steckbrief.</> },
{ x: 19.4, y: 38, w: 60, h: 41, text: <>Steckbrief: ein Klick auf den Namen öffnet das Profil. Bei eigenen Charakteren setzt du hier Ort und Verfügbarkeit.</> },
{ x: 32, y: 85.4, w: 28, h: 4.4, text: <>Ort und Status für jeden deiner Charaktere, auch mit einem Tipp auf den Ort der Szene.</> },
{ x: 61.8, y: 85.4, w: 17.6, h: 4.4, text: <>+ Zustand.</> },
{ x: 21.7, y: 94.4, text: <>Spalte ausblenden.</> },
]
} },
          ],
        },
      ]}
    />
  );
}

export function DiceShot() {
  return (
    <HelpShot
      src="/hilfe/wuerfeln.webp"
      alt="Der Reiter Würfeln unter einer Szene"
      width={614}
      height={495}
      marks={[
        { x: 8, y: 1, w: 7.4, h: 8.4, text: <>Reiter Würfeln unter dem Schreibfeld.</> },
        { x: 1, y: 16.2, w: 48, h: 6.6, text: <>Würfel, Ja / Nein oder Schicksalswiege.</> },
        { x: 2.6, y: 57.8, w: 94.4, h: 7.4, text: <>Wert aus dem ChaBo: Attribut, Talent, Kampf oder Zauber.</> },
        { x: 2.6, y: 70.2, w: 14, h: 7.6, text: <>Welcher Würfel (W4 bis W100).</> },
        { x: 2.6, y: 82.4, w: 94.4, h: 7.4, text: <>Gegen wen? Der andere Charakter bekommt eine Benachrichtigung.</> },
        { x: 2.6, y: 90.6, w: 15.4, h: 6.8, text: <>Würfeln. Das Ergebnis steht danach in der Szene.</> },
      ]}
    />
  );
}

export function ConditionShots() {
  return (
    <HelpTour
      label="Zustand setzen"
      groups={[
        {
          label: "Computer",
          views: [
            { label: "Zustand wählen", shot: {
narrow: true,
src: "/hilfe/zustand-waehlen.webp",
alt: "Zustand auswählen in der Spalte einer Szene",
width: 345,
height: 500,
marks: [
{ x: 11, y: 12.6, w: 79, h: 9.8, text: <>Für welchen deiner Charaktere.</> },
{ x: 11, y: 25, w: 79, h: 10.8, text: <>Zustand suchen …</> },
{ x: 11, y: 38, w: 79, h: 25, text: <>… oder nach Art blättern.</> },
{ x: 11, y: 66, w: 79, h: 17.4, text: <>Antippen wählt den Zustand aus.</> },
]
} },
            { label: "Stärke wählen", shot: {
narrow: true,
src: "/hilfe/zustand-staerke.webp",
alt: "Stärke des Zustands wählen",
width: 345,
height: 500,
marks: [
{ x: 11, y: 21.2, w: 79, h: 12, text: <>Der gewählte Zustand. Das Kreuz wählt einen anderen.</> },
{ x: 11, y: 35.6, w: 79, h: 15.2, text: <>Stärke: Leicht, Mittel, Stark oder Sehr stark.</> },
{ x: 11, y: 52.8, w: 79, h: 16.4, text: <>Was er beim Würfeln schwerer oder leichter macht.</> },
{ x: 11, y: 86, w: 36, h: 9, text: <>Hinzufügen. Der Zustand bleibt, bis du ihn entfernst.</> },
]
} },
          ],
        },
      ]}
    />
  );
}

export function ComposerShot() {
  return (
    <HelpShot
      src="/hilfe/schreiben.webp"
      alt="Das Schreibfeld unter einer Szene am Computer"
      width={800}
      height={320}
      marks={[
        { x: 1, y: 5.6, w: 21, h: 14.4, text: <>Reiter Schreiben, Würfeln und Chat.</> },
        { x: 1, y: 24.4, w: 32, h: 8, text: <>Als wer du schreibst.</> },
        { x: 1, y: 36.8, w: 13.4, h: 10.2, text: <>Bündeln: mehrere Abschnitte in einer Nachricht, jeder mit eigenem Charakter.</> },
        { x: 83.1, y: 27, text: <>ChaBo des Charakters öffnen.</> },
        { x: 87.75, y: 27, text: <>Feder: als Erzähler:in schreiben.</> },
        { x: 92.25, y: 27, text: <>Formatierung anzeigen.</> },
        { x: 96.75, y: 27, text: <>Maske: den Charakter verbergen.</> },
        { x: 20.6, y: 86, w: 43, h: 10, text: <>Wer danach dran ist.</> },
      ]}
    />
  );
}

export function ClockShot() {
  return (
    <HelpShot
      src="/hilfe/spieluhr.webp"
      alt="Uhr, Kalender, Mond und Wetter oben in einer Szene"
      width={800}
      height={170}
      marks={[
        { x: 7.5, y: 10, w: 14, h: 78, text: <>Uhr: öffnet die große Uhr, dort auch „Zeit stellen“.</> },
        { x: 31.5, y: 10, w: 14, h: 78, text: <>Kalenderblatt: Tag der Szene, öffnet den Kalender.</> },
        { x: 55, y: 10, w: 14, h: 78, text: <>Mond: öffnet den Mondkalender.</> },
        { x: 79, y: 10, w: 14, h: 78, text: <>Wetter: Auswahl mit Gradzahl.</> },
      ]}
    />
  );
}
