// Testseite: Kapitelstreifen in einer langen Szene (bleibt oben, zeigt das aktuelle Kapitel, öffnet die Liste) und einklappbare Kapitel.
import { createRoot } from "react-dom/client";
import { ChapterStrip } from "@/app/story/[id]/chapter-strip";
import { ChapterFold } from "@/app/story/[id]/chapter-fold";

const chapters = [
  { anchor: "kapitel-anfang", n: 1, title: "Anfang" },
  { anchor: "kapitel-1", n: 2, title: "Der Geburtstag" },
  { anchor: "kapitel-2", n: 3, title: "Die Party" },
];
const filler = (k: string, n: number) => Array.from({ length: n }, (_, i) => <p key={`${k}${i}`} id={`beitrag-${k}${i}`} style={{ margin: "0 0 12px", height: 60 }}>Beitrag {k}{i}</p>);

createRoot(document.getElementById("root")!).render(
  <div style={{ maxWidth: 640, padding: 16 }} className="text-fg">
    <h1>Szene</h1>
    <ChapterStrip chapters={chapters} />
    <div id="beitragsliste">
      <h3 id="kapitel-anfang" className="scroll-mt-20">Kapitel 1 Anfang</h3>
      <ChapterFold storyPostId="test" id="anfang" count={6} defaultOpen={false}>
        {filler("a", 6)}
      </ChapterFold>
      <h3 id="kapitel-1" className="scroll-mt-20">Kapitel 2 Der Geburtstag</h3>
      <ChapterFold storyPostId="test" id="k1" count={6} defaultOpen={false}>
        {filler("b", 6)}
      </ChapterFold>
      <h3 id="kapitel-2" className="scroll-mt-20">Kapitel 3 Die Party</h3>
      <ChapterFold storyPostId="test" id="k2" count={30} defaultOpen>
        {filler("c", 30)}
      </ChapterFold>
    </div>
  </div>,
);
