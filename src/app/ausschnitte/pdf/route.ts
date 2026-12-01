import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { clipsToPdfInput, type Clip } from "@/lib/clips";
import { loadCollection } from "@/lib/clip-server";
import { buildClipsPdf } from "@/lib/clips-pdf";
import { exportFileName } from "@/lib/data-export";

export const dynamic = "force-dynamic";

// Dateiname ohne Umlaute und Sonderzeichen für Programme, die nur den einfachen Namen lesen (der volle Name steht in filename*)
const asciiName = (name: string) => name.replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "_");

// Gespeicherte Ausschnitte als PDF-Datei zum Herunterladen: eine ganze Sammlung (?sammlung=) oder ein einzelner Ausschnitt (?ausschnitt=).
// Nur die eigenen: die Zugriffsregeln der Datenbank lassen nichts anderes zu.
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return new NextResponse("Nicht angemeldet.", { status: 401 });

    let title: string;
    let subtitle: string;
    let clips: Clip[];
    const collectionId = params.get("sammlung");
    const clipId = params.get("ausschnitt");
    if (collectionId) {
      const collection = await loadCollection(supabase, collectionId);
      if (!collection) return new NextResponse("Nicht gefunden.", { status: 404 });
      title = collection.name;
      subtitle = collection.characterName;
      clips = collection.clips;
    } else if (clipId && /^[0-9a-f-]{36}$/i.test(clipId)) {
      const { data: clip } = await supabase
        .from("scene_clips")
        .select("id, title, note, scene_title, story_post_id, items, created_at")
        .eq("id", clipId)
        .maybeSingle<Clip>();
      if (!clip) return new NextResponse("Nicht gefunden.", { status: 404 });
      title = clip.title;
      // Die Szene steht schon in der Zeile unter dem Titel
      subtitle = "";
      // Der Titel steht schon im Kopf der Seite
      clips = [{ ...clip, title: "" }];
    } else return new NextResponse("Sammlung oder Ausschnitt fehlt.", { status: 400 });

    const input = clipsToPdfInput(title, subtitle, clips);
    const buffer = await buildClipsPdf(input);
    const file = exportFileName(title, "pdf");
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${asciiName(file)}"; filename*=UTF-8''${encodeURIComponent(file)}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    console.error("[ausschnitte/pdf]", err);
    return new NextResponse(`PDF-Fehler: ${String(err)}`, { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
