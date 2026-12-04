"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { VenetianMask } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { OwnMask, SceneMask } from "@/lib/scene-mask";

type Value = {
  // Alle Schreibprofile der Szene und davon die eigenen (mit Charakter)
  masks: SceneMask[];
  own: OwnMask[];
  // Ein Profil, das erst während des Lesens dazugekommen ist, nachschlagen
  lookup: (id: string) => Promise<SceneMask | null>;
  // Gerade gespeichertes eigenes Profil: gilt sofort, nicht erst nach dem Nachladen der Seite
  rememberOwn: (mask: OwnMask) => void;
};

const Context = createContext<Value>({ masks: [], own: [], lookup: async () => null, rememberOwn: () => {} });
export const useSceneMasks = () => useContext(Context);

export function SceneMaskProvider({ storyPostId, masks, own, children }: { storyPostId: string; masks: SceneMask[]; own: OwnMask[]; children: React.ReactNode }) {
  const router = useRouter();
  const [fresh, setFresh] = useState<SceneMask[]>([]);
  const all = useMemo(() => {
    const byId = new Map(masks.map((m) => [m.id, m]));
    for (const m of fresh) byId.set(m.id, m);
    return [...byId.values()];
  }, [masks, fresh]);
  const allRef = useRef(all);
  useEffect(() => {
    allRef.current = all;
  }, [all]);

  const remember = useCallback((m: SceneMask) => setFresh((prev) => [...prev.filter((p) => p.id !== m.id), { id: m.id, label: m.label, color: m.color }]), []);
  const lookup = useCallback(
    async (id: string) => {
      const known = allRef.current.find((m) => m.id === id);
      if (known) return known;
      const { data } = await createClient().from("scene_masks").select("id, label, color").eq("id", id).maybeSingle<SceneMask>();
      if (data) remember(data);
      return data;
    },
    [remember],
  );

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`scene-masks-${storyPostId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "scene_masks", filter: `story_post_id=eq.${storyPostId}` }, (payload) => {
        if (payload.eventType !== "DELETE") remember(payload.new as SceneMask);
        router.refresh();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [storyPostId, remember, router]);

  // Vorgemerktes gilt nur, bis die Seite neue Daten liefert (dann ist `own` ein neues Feld)
  const [saved, setSaved] = useState<{ base: OwnMask[]; mask: OwnMask } | null>(null);
  const mine = useMemo(() => (saved && saved.base === own ? [...own.filter((m) => m.characterId !== saved.mask.characterId), saved.mask] : own), [own, saved]);
  const rememberOwn = useCallback(
    (mask: OwnMask) => {
      setSaved({ base: own, mask });
      remember(mask);
    },
    [own, remember],
  );

  const value = useMemo(() => ({ masks: all, own: mine, lookup, rememberOwn }), [all, mine, lookup, rememberOwn]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

// Statt eines Bildes: Maske in der Farbe des Profils
export function MaskAvatar({ color, size = 32 }: { color: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full border-2 bg-surface-2"
      style={{ width: size, height: size, borderColor: color, color }}
    >
      <VenetianMask style={{ width: size * 0.55, height: size * 0.55 }} strokeWidth={2} />
    </span>
  );
}
