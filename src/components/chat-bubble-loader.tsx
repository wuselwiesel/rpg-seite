import { createClient } from "@/lib/supabase/server";
import { getActiveCharacter, getOwnCharacters } from "@/lib/active-character";
import { getActiveWorld } from "@/lib/worlds";
import { getUnreadCounts } from "@/lib/chat-reads";
import { getAccountUnread } from "@/lib/account-chat";
import { ChatBubble } from "./chat-bubble";

// Konten, denen die Chat-Blase am Handy einmal ausgeschaltet wird (Wunsch der Betreiberin). Der Schalter im Menü bleibt
// benutzbar: Wer die Blase dort wieder einschaltet, behält sie.
const PHONE_OFF_ONCE = new Set(["b035c9e6-bf09-409f-a84a-d2936f06a26c"]);

// Lädt nur die ungelesenen Zähler für den Start; die Chatliste holt die Blase erst beim Öffnen.
export async function ChatBubbleLoader() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const world = await getActiveWorld(user.id);
  const characters = world ? await getOwnCharacters(user.id, world.id) : [];
  const myCharacterIds = characters.map((c) => c.id);
  const active = world ? await getActiveCharacter(user.id, world.id) : null;
  const [rpUnread, accountUnread] = await Promise.all([
    myCharacterIds.length ? getUnreadCounts(user.id, myCharacterIds, active?.id) : Promise.resolve({}),
    getAccountUnread(user.id),
  ]);

  return (
    <ChatBubble
      userId={user.id}
      offOnPhoneOnce={PHONE_OFF_ONCE.has(user.id)}
      myCharacterIds={myCharacterIds}
      initialRpUnread={rpUnread}
      initialAccountUnread={accountUnread}
    />
  );
}
