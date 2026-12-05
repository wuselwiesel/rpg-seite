// Spalten einer RPG-Chatnachricht im Vollbild-Chat (samt Absender, Reaktionen und geteiltem Beitrag oder Story)
export const RP_MESSAGE_SELECT =
  "*, characters(id, name, username, avatar_url, theme_accent, owner_id), reactions(emoji, character_id), shared_post:shared_post_id(id, content, media_url, media_type, media_urls, characters!posts_character_id_fkey(name, username, avatar_url)), story:story_id(id, image_url, video_url, bg, text_content, expires_at)";
