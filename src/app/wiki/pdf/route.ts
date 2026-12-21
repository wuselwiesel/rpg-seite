import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getActiveWorld } from "@/lib/worlds";
import { getWikiFolders, getWikiOrder, getWikiPageRows, getWikiTypes } from "@/lib/wiki-data";
import { buildWikiTree, type TreeFolder, type TreePage } from "@/lib/wiki-tree";
import { buildWikiPdf, htmlToBlocks, type WikiPdfPage } from "@/lib/wiki-pdf";
import { exportFileName } from "@/lib/data-export";

export const dynamic = "force-dynamic";

// Dateiname ohne Umlaute und Sonderzeichen für Programme, die nur den einfachen Namen lesen (der volle Name steht in filename*)
const asciiName = (name: string) => name.replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "_");

// Alle Wiki-Seiten der aktiven Welt als ein PDF, in der Reihenfolge der Seitenleiste (Ordner, Seiten, Unterseiten).
// Nur, was die Person lesen darf (Zugriffsregeln der Datenbank); Entwürfe und geheime Felder bleiben draußen.
export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return new NextResponse("Nicht angemeldet.", { status: 401 });
    const world = await getActiveWorld(user.id);
    if (!world) return new NextResponse("Keine Welt gewählt.", { status: 404 });

    const [folders, rows, order, types, { data: full }] = await Promise.all([
      getWikiFolders(world.id),
      getWikiPageRows(world.id),
      getWikiOrder(world.id),
      getWikiTypes(world.id),
      supabase
        .from("wiki_pages")
        .select("id, content, fields")
        .eq("world_id", world.id)
        .eq("is_draft", false)
        .returns<{ id: string; content: string | null; fields: { title: string; text: string }[] | null }[]>(),
    ]);
    const body = new Map((full ?? []).map((p) => [p.id, p]));
    const typeLabel = new Map(types.map((t) => [t.id as string, t.label]));
    const tree = buildWikiTree(folders, rows.filter((r) => !r.is_draft && body.has(r.id)), order);

    const pages: WikiPdfPage[] = [];
    const addPage = (p: TreePage, trail: string, depth: number) => {
      const b = body.get(p.id);
      pages.push({
        title: p.title,
        trail,
        depth,
        typeLabel: p.page_type ? (typeLabel.get(p.page_type) ?? null) : null,
        lead: p.lead?.trim() || null,
        fields: (b?.fields ?? []).filter((f) => f.title?.trim() && f.text?.trim()),
        blocks: htmlToBlocks(b?.content ?? ""),
      });
      for (const c of p.children) addPage(c, trail ? `${trail} › ${p.title}` : p.title, depth + 1);
    };
    const addFolder = (f: TreeFolder, parentTrail: string) => {
      const trail = parentTrail ? `${parentTrail} › ${f.name}` : f.name;
      for (const p of f.pages) addPage(p, trail, 0);
      for (const c of f.children) addFolder(c, trail);
    };
    for (const f of tree.folders) addFolder(f, "");
    for (const p of tree.loose) addPage(p, "", 0);

    const today = new Date().toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin" });
    const buffer = await buildWikiPdf({ worldName: world.name, subtitle: `${pages.length} ${pages.length === 1 ? "Seite" : "Seiten"}, Stand ${today}`, pages });
    const file = exportFileName(`Wiki ${world.name}`, "pdf");
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${asciiName(file)}"; filename*=UTF-8''${encodeURIComponent(file)}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    console.error("[wiki/pdf]", err);
    return new NextResponse(`PDF-Fehler: ${String(err)}`, { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
