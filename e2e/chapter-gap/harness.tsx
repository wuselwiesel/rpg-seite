// Testseite: letzte Nachricht einer Szene und darunter der Schreibbereich mit der Linie „+ Kapitel oder neue Szene“.
import { createRoot } from "react-dom/client";
import { StoryComposer } from "@/app/story/[id]/story-composer";
import { StoryEntryItem } from "@/app/story/[id]/story-entry-item";
import type { Character, StoryEntry } from "@/lib/types";

const mk = (id: string, name: string) => ({ id, owner_id: "u1", world_id: "w", name, avatar_url: null, bio: null, sheet_url: null }) as unknown as Character;
const own = [mk("a", "Ayla")];
const entry = { id: "e1", story_post_id: "s1", character_id: "a", author_id: "u2", kind: "post", content: "<p>Die letzte Nachricht der Szene.</p>", created_at: "2026-12-13T10:00:00Z", characters: { id: "a", name: "Ayla", avatar_url: null } } as unknown as StoryEntry;

createRoot(document.getElementById("root")!).render(
  <div style={{ maxWidth: 560, padding: 16 }} className="text-fg">
    <StoryEntryItem entry={entry} storyPostId="s1" canManage={false} mentionCharacters={own} />
    <StoryComposer
      storyPostId="s1"
      worldId="w"
      ownCharacters={own}
      activeCharacterId="a"
      characters={own}
      participantIds={["a"]}
      calendar={{ months: [], weekdays: [] } as never}
      locations={[]}
      sceneLocation={null}
      userId="u1"
      worldMembers={[]}
    />
    <div id="daneben" style={{ height: 200 }}>daneben</div>
  </div>,
);
