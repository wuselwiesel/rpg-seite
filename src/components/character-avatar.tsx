import { DEFAULT_AVATAR_URL } from "@/lib/default-avatar";

// Standard-Silhouette (gleiche Grafik wie public/avatar-standard.svg), direkt eingebettet: kein Nachladen, kein Flackern
// slice: füllt auch hochformatige Rahmen (ChaBo-Porträt), die Seiten werden angeschnitten
export function Silhouette() {
  return (
    <svg viewBox="0 0 736 736" preserveAspectRatio="xMidYMid slice" aria-hidden className="h-full w-full">
      <rect width="736" height="736" fill="#e6e1f0" />
      <circle cx="369" cy="301" r="148" fill="#b3abcd" />
      <circle cx="366" cy="773" r="278" fill="#b3abcd" />
    </svg>
  );
}

export function CharacterAvatar({
  name,
  avatarUrl,
  size = 40,
}: {
  name: string;
  avatarUrl: string | null | undefined;
  size?: number;
}) {
  // Wurde das Standardbild als Adresse gespeichert (Schnell-NPCs), zählt es wie „kein Bild“
  const own = avatarUrl && avatarUrl !== DEFAULT_AVATAR_URL ? avatarUrl : null;
  return (
    <div
      style={{ width: size, height: size }}
      role={own ? undefined : "img"}
      aria-label={own ? undefined : name}
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 font-semibold text-fg"
    >
      {own ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img loading="lazy" decoding="async" src={own} alt={name} draggable={false} className="h-full w-full object-cover" />
      ) : (
        <Silhouette />
      )}
    </div>
  );
}
