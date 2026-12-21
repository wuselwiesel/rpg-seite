export type Profile = {
  id: string;
  username: string;
  nickname: string | null;
  avatar_url: string | null;
  created_at: string;
  // Beitritte in Welten ankündigen (Willkommens-Karte) und App-weite Vorstellung
  announce_joins?: boolean;
  intro_public?: boolean;
};

export type World = {
  id: string;
  name: string;
  description: string | null;
  cover_image_url: string | null;
  created_by: string;
  created_at: string;
  welcome_html?: string | null;
  talent_config?: unknown;
  nature_config?: unknown;
  spell_config?: unknown;
  wiki_home?: unknown;
  // Wiki-Design der Welt (siehe lib/wiki-style.ts); null = Standard
  wiki_style?: unknown;
  // Standard-Inhaltsverzeichnis für alle Wiki-Seiten der Welt (siehe lib/wiki-toc.ts)
  wiki_toc_default?: unknown;
  // Würfeln eingeschaltet (Standard) oder ausgeschaltet
  dice_enabled?: boolean;
  // Schicksalswürfel der Welt (Standard: an)
  fate_enabled?: boolean;
  // Feld „Haus / Familie“ der Charaktere (Standard: an)
  house_enabled?: boolean;
  // Felder „Zitat“ und „Status-Zeile“ der Charaktere (Standard: an)
  quote_enabled?: boolean;
  status_enabled?: boolean;
  // Öffentlich: erscheint in „Welten entdecken“ und der Suche; Übungswelt: gemeinsam genutzte Beispielwelt
  is_public?: boolean;
  is_demo?: boolean;
  // Beitritt: offen, auf Anfrage (Admins genehmigen) oder nur durch Einladung der Admins
  join_mode?: "open" | "request" | "invite";
  // Erkunden vor dem Beitritt: aus, Info (Willkommen, Wiki, Figuren) oder alles (auch Szenen)
  preview?: "none" | "info" | "full";
  // Geheime Felder in Bögen und Beziehungen erlaubt (Standard) oder in dieser Welt nicht mehr neu anlegbar
  allow_secrets?: boolean;
  // Besetzung (Rollenliste im Wiki) eingeschaltet
  cast_enabled?: boolean;
  // Jede Figur bekommt einen Wiki-Eintrag mit ChaBo-Angaben (Standard: aus)
  character_wiki_enabled?: boolean;
  // Felder, die jeder Figuren-Eintrag zu Beginn hat ([{ icon, title, secret }])
  character_wiki_template?: unknown;
  // Neue Charaktere normaler Mitglieder starten „zur Prüfung“ (Admins genehmigen)
  review_characters?: boolean;
  // Rechte-Tabelle (siehe lib/world-permissions.ts); fehlende Schlüssel gelten als „alle Mitglieder“
  permissions?: Record<string, string> | null;
};

export type Friendship = {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted";
  created_at: string;
  requester?: Profile | null;
  addressee?: Profile | null;
};

export type CharacterGender = "maennlich" | "weiblich" | "divers";
export type CharacterSpecies = "mensch" | "vampir" | "werwolf";

export type Character = {
  // Werte der Auswahllisten der Welt (Listen-ID → Text), siehe lib/choice-lists.ts
  choices?: Record<string, string> | null;
  id: string;
  // gesetzt = gelöscht: nirgends mehr auswählbar, Inhalte bleiben erhalten
  deleted_at?: string | null;
  // gesetzt = verstorben: nicht mehr spielbar, eigene Liste; Angaben dazu in death_info (lib/character-death.ts)
  died_at?: string | null;
  death_info?: unknown;
  owner_id: string;
  world_id: string;
  name: string;
  username?: string | null;
  theme_font?: string | null;
  theme_accent?: string | null;
  theme_bg?: string | null;
  house?: string | null;
  quote?: string | null;
  avatar_url: string | null;
  banner_url?: string | null;
  status_text?: string | null;
  // Verfügbar oder beschäftigt und wo der Charakter gerade ist (für alle in der Welt sichtbar)
  availability?: "free" | "busy" | null;
  location?: string | null;
  custom_fields?: { icon: string; title: string; text: string }[];
  bio: string | null;
  sheet_url: string | null;
  gender?: CharacterGender | null;
  species?: CharacterSpecies;
  // Frei gewähltes Zeichen neben dem Namen (Emoji, Symbol oder :eigenes-emoji:).
  name_symbol?: string | null;
  // NPC: Charakter ohne Spieler:in dahinter (owner_id = Anleger:in)
  is_npc?: boolean;
  // Prüfung durch Admins: zur Prüfung, genehmigt oder abgelehnt (mit Hinweis)
  review_status?: "pending" | "approved" | "rejected";
  review_note?: string | null;
  // Zur Vergabe freigegeben: Mitglieder können den Charakter oder NPC anfragen
  claimable?: boolean;
  // Frei: normaler Charakter (kein NPC) ohne Spieler:in, angelegt zum Anbieten; zählt nicht zu den spielbaren Charakteren der Anleger:in
  vacant?: boolean;
  // Online (grüner Punkt) oder offline (grauer Punkt), von der Besitzer:in gesetzt
  presence_online?: boolean;
  relationship_status?: CharacterRelationshipStatus | null;
  partner_character_id?: string | null;
  best_friend_character_id?: string | null;
  created_at: string;
  worlds?: { name: string; quote_enabled?: boolean | null; status_enabled?: boolean | null; review_characters?: boolean | null } | null;
};

export type CharacterRelationshipStatus = "single" | "beziehung" | "kompliziert" | "verheiratet";

export type Post = {
  id: string;
  character_id: string;
  title: string;
  content: string;
  tags: string[];
  media_url?: string | null;
  media_type?: "image" | "video" | null;
  media_urls?: string[] | null;
  pinned?: boolean;
  publish_at?: string;
  story_post_id?: string | null;
  story_post?: { id: string; title: string } | null;
  post_tags?: { characters: { id: string; name: string; username: string | null } | null }[];
  created_at: string;
  updated_at?: string | null;
  characters: Character | null;
  comments?: { count: number }[];
  likes?: { character_id: string }[];
  reactions?: { emoji: string; character_id: string; characters?: { name: string } | null }[];
  // Zusätzliche, nicht echte Likes obendrauf – von der Besitzerin/dem Besitzer frei wählbar (Popularität je Charakter).
  bonus_likes?: number;
};

export type Comment = {
  id: string;
  post_id: string;
  character_id: string | null;
  content: string;
  parent_id?: string | null;
  created_at: string;
  updated_at?: string | null;
  characters: Character | null;
  likes?: { character_id: string }[];
  pending?: boolean;
  // Kommentar von einem frei erfundenen "Profil" statt einem echten Charakter (nur für eigene
  // Beiträge erstellbar) - für alle außer der Account-Inhaberin/dem -Inhaber nicht von echten zu
  // unterscheiden.
  fake_author_id?: string | null;
  fake_name?: string | null;
  fake_avatar_url?: string | null;
};

export type StoryArc = {
  id: string;
  world_id: string;
  name: string;
  created_by: string;
  created_at: string;
};

export type StoryPost = {
  id: string;
  world_id: string;
  character_id: string;
  arc_id: string | null;
  title: string;
  content: string;
  tags: string[];
  is_private: boolean;
  pinned: boolean;
  locked: boolean;
  archived: boolean;
  location: string | null;
  in_world_time: string | null;
  // Zeitpunkt im Kalender der Welt (für die Zeitleiste)
  event_year?: number | null;
  event_month?: number | null;
  event_day?: number | null;
  event_end_year?: number | null;
  event_end_month?: number | null;
  event_end_day?: number | null;
  turn_character_id: string | null;
  turn_mask_id?: string | null;
  turn_set_at: string | null;
  narrator?: boolean;
  ai_summary?: string | null;
  ai_summary_count?: number | null;
  // Selbst geschriebene Zusammenfassung der Szene zum Nachlesen
  recap?: string | null;
  // Kurzbeschreibung für die Zeitleiste (höchstens 300 Zeichen)
  short_summary?: string | null;
  // Als Spoiler markiert: Inhalt verborgen, bis man ihn anklickt
  is_spoiler?: boolean;
  // Atmosphäre: Hintergrundbild und Musik-Link der Szene
  ambience_image_url?: string | null;
  ambience_music_url?: string | null;
  recap_at?: string | null;
  // Kapitel = neue Szene: die Szene, auf die diese folgt
  previous_story_id?: string | null;
  // Kapitel 1 = Szenenanfang: eigener Name und eigene Bezeichnung (leer = „Anfang“)
  chapter_one_title?: string | null;
  chapter_one_label?: string | null;
  main_branch_name?: string | null;
  created_at: string;
  characters: Character | null;
  story_entries?: { count: number }[];
  story_arcs?: { name: string } | null;
  story_post_arcs?: { arc_id: string; story_arcs: { name: string } | null }[];
};

export type StoryEntry = {
  id: string;
  // Als Spoiler markiert: Inhalt verborgen, bis man ihn anklickt
  is_spoiler?: boolean;
  story_post_id: string;
  character_id: string;
  content: string;
  created_at: string;
  updated_at?: string | null;
  characters: Character | null;
  roll_label?: string | null;
  // Welcher Wert/Skill vom Charakterbogen gewürfelt wurde (z.B. "Überzeugen/Manipulieren") -
  // getrennt vom frei formulierten roll_label, damit beides erhalten bleibt.
  roll_stat_name?: string | null;
  roll_value?: number | null;
  // Erschwernis/Erleichterung, die auf den Wert angerechnet wurde (z.B. -2 oder +2).
  roll_bonus?: number | null;
  roll_die?: number | null;
  roll_result?: number | null;
  roll_success?: boolean | null;
  roll_target_character_id?: string | null;
  roll_target_character?: { name: string } | null;
  // Verbleibende Glückspunkte (aus dem Charakterbogen) für diesen Charakter in dieser Szene,
  // Stand nach diesem Wurf - null, wenn kein Glück-Wert bekannt/verknüpft ist.
  roll_luck_remaining?: number | null;
  roll_condition?: string | null;
  // Kampf: Angriff, Abwehr, Rückzug, Treffer ohne Abwehr (lib/combat.ts)
  combat_kind?: "attack" | "defense" | "retreat" | "hit" | "rest" | "recover" | null;
  // „yesno“: Ja/Nein-Wurf ohne Zahlen (roll_success = Ja); roll_secret: nur für die Besitzerin der würfelnden Figur sichtbar
  roll_kind?: "yesno" | null;
  // Verborgen geschrieben: statt eines Charakters das anonyme Schreibprofil (lib/scene-mask.ts)
  mask_id?: string | null;
  mask?: { id: string; label: string; color: string } | null;
  // Strang innerhalb der Szene (null = Hauptstrang)
  branch_id?: string | null;
  // Wurf auf ein verborgenes Profil
  roll_target_mask_id?: string | null;
  roll_target_mask?: { label: string } | null;
  roll_secret?: boolean;
  kind?: "entry" | "narrator" | "chapter";
  // Ankündigung („Ein neuer Tag“): Marke wie ein Kapitel, aber ohne Nummer und nicht in Kapitelleiste, Zeitleiste oder Kalender
  is_announcement?: boolean | null;
  chapter_title?: string | null;
  chapter_summary?: string | null;
  // Zusammenfassungen je Strang an einer Kapitel-Marke: { Strang-ID: Text }
  chapter_branch_summaries?: Record<string, string> | null;
  // Eigene Bezeichnung statt „Kapitel N“
  chapter_label?: string | null;
  // Datum der Kapitel-Marke im Kalender der Welt
  event_year?: number | null;
  event_month?: number | null;
  event_day?: number | null;
};

export type Chat = {
  id: string;
  name: string | null;
  is_group: boolean;
  avatar_url?: string | null;
  created_by: string;
  created_at: string;
};

export type Message = {
  id: string;
  chat_id: string;
  character_id: string;
  content: string;
  image_url?: string | null;
  reply_to_id?: string | null;
  shared_post_id?: string | null;
  story_id?: string | null;
  created_at: string;
  updated_at?: string | null;
  characters: Character | null;
  reactions?: { emoji: string; character_id: string }[];
  // Nachgeladen bzw. per Embed: Antwort-Ziel, geteilter Beitrag, Story
  shared_post?: SharedPostPreview | null;
  story?: StoryPreview | null;
  pending?: boolean;
};

export type SharedPostPreview = {
  id: string;
  content: string;
  media_url: string | null;
  media_type: "image" | "video" | null;
  media_urls: string[] | null;
  characters: { name: string; username: string | null; avatar_url: string | null } | null;
};

export type StoryPreview = {
  id: string;
  image_url: string | null;
  video_url: string | null;
  bg: string | null;
  text_content: string | null;
  expires_at: string;
};

export type WikiCategory = "ort" | "npc" | "fraktion" | "sonstiges";

export type WikiFolder = {
  id: string;
  world_id: string;
  parent_id: string | null;
  name: string;
  created_by: string | null;
  created_at: string;
};

export type WikiPage = {
  id: string;
  world_id: string;
  category: WikiCategory;
  folder_id?: string | null;
  // Oberseite: macht diese Seite zur Unterseite.
  parent_page_id?: string | null;
  title: string;
  lead?: string | null;
  content: string;
  aliases?: string[];
  cover_image_url?: string | null;
  icon_url?: string | null;
  gallery?: string[];
  page_type?: string | null;
  // Wiki-Seite einer Figur (genau eine je Figur)
  character_id?: string | null;
  tags?: string[];
  event_label?: string | null;
  event_end_label?: string | null;
  event_year?: number | null;
  event_month?: number | null;
  event_day?: number | null;
  event_end_year?: number | null;
  event_end_month?: number | null;
  event_end_day?: number | null;
  // Entwurf: nur die Autorin sieht die Seite (Leseregel in der Datenbank).
  is_draft?: boolean;
  // Steckbrief: Zeilen aus Symbol, Titel, Text (wie die Profilfelder).
  fields?: { icon: string; title: string; text: string }[];
  // Eigenes Inhaltsverzeichnis (siehe lib/wiki-toc.ts); null = Standard
  toc?: unknown;
  created_by: string;
  created_at: string;
  updated_at: string;
  // Wer die Seite zuletzt inhaltlich geändert hat (Auslöser in der Datenbank)
  updated_by?: string | null;
};

export type CharacterRelationship = {
  id: string;
  world_id: string;
  character_a_id: string;
  character_b_id: string;
  type: string;
  color: string;
  label: string | null;
  category: RelationshipCategory;
  family_role: FamilyRole | null;
  // Sicht von B auf A (leer = wie type)
  type_b?: string | null;
  is_secret?: boolean;
  ended_on?: string | null;
  ended_label?: string | null;
  created_by: string;
  created_at: string;
  updated_at?: string;
};

export type RelationshipCategory = "familie" | "liebe" | "freundschaft" | "buendnis" | "rivalitaet" | "sonstiges";
export type FamilyRole = "eltern" | "partner" | "geschwister" | "verwandt" | "halbgeschwister" | "adoptiv";

export type RelationshipHistoryEntry = {
  id: string;
  relationship_id: string;
  type: string;
  category: RelationshipCategory;
  color: string;
  label: string | null;
  note: string | null;
  type_b?: string | null;
  ended_on?: string | null;
  ended_label?: string | null;
  // Vom Nutzer gewähltes Datum, ab dem dieser Stand gilt (sonst zählt created_at).
  occurred_on?: string | null;
  created_at: string;
};

export const ACTIVE_CHARACTER_COOKIE = "active_character_id";
// Auswahl von Welt und Charakter soll das Schließen der App überdauern (sonst Session-Cookie).
export const SELECTION_COOKIE_OPTIONS = { path: "/", httpOnly: false, sameSite: "lax" as const, maxAge: 60 * 60 * 24 * 365 };
export const ACTIVE_WORLD_COOKIE = "active_world_id";

export type Story = {
  id: string;
  character_id: string;
  image_url: string | null;
  video_url: string | null;
  text_content: string | null;
  bg: string | null;
  overlays: StoryOverlay[] | null;
  audio_url: string | null;
  audio_name: string | null;
  audio_start: number | null;
  audio_length: number | null;
  stickers?: unknown;
  created_at: string;
  expires_at: string;
};

// Frei platzierbarer Text auf einer Story; x/y = Mittelpunkt in % der Bühne, size in % der Breite.
export type StoryOverlay = { id: string; t: string; x: number; y: number; size: number; color: string };

export type Highlight = {
  id: string;
  character_id: string;
  title: string;
  created_at: string;
  highlight_stories?: { position: number; stories: Story | null }[];
};

// "Redaktion": Out-of-Character-Posts/Umfragen vom Account selbst (nicht von einem Charakter).
export type RedaktionPost = {
  id: string;
  author_id: string;
  content: string;
  media_url: string | null;
  media_type: "image" | "video" | null;
  media_urls: string[] | null;
  story_post_id: string | null;
  tags: string[];
  poll_multi_select: boolean;
  poll_show_voters: boolean;
  poll_character_mode: boolean;
  poll_closes_at: string | null;
  created_at: string;
  updated_at: string | null;
  author?: Pick<Profile, "id" | "username" | "nickname" | "avatar_url"> | null;
  story_post?: { id: string; title: string } | null;
  poll_options?: RedaktionPollOption[];
  comment_count?: number;
};

export type RedaktionPollOption = {
  id: string;
  post_id: string;
  label: string;
  character_id: string | null;
  position: number;
  character?: { id: string; name: string; avatar_url: string | null } | null;
  vote_count?: number;
  voters?: { id: string; username: string; nickname: string | null }[];
};

export type RedaktionComment = {
  id: string;
  post_id: string;
  author_id: string;
  content: string;
  parent_id: string | null;
  created_at: string;
  updated_at: string | null;
  author?: Pick<Profile, "id" | "username" | "nickname" | "avatar_url"> | null;
};

export type RedaktionProfileField = { icon: string; title: string; text: string };

export type RedaktionProfile = {
  user_id: string;
  bio: string | null;
  status_text: string | null;
  banner_url: string | null;
  theme_font: string | null;
  theme_accent: string | null;
  theme_bg: string | null;
  name_symbol?: string | null;
  custom_fields: RedaktionProfileField[];
  pinned_post_ids: string[];
  updated_at: string;
};
