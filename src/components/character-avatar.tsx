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
  deceased = false,
}: {
  name: string;
  avatarUrl: string | null | undefined;
  size?: number;
  // Verstorben: Bild grau, kleines Kreuz unten rechts
  deceased?: boolean;
}) {
  // Wurde das Standardbild als Adresse gespeichert (Schnell-NPCs), zählt es wie „kein Bild“
  const own = avatarUrl && avatarUrl !== DEFAULT_AVATAR_URL ? avatarUrl : null;
  const circle = (
    <div
      style={{ width: size, height: size }}
      role={own ? undefined : "img"}
      aria-label={own ? undefined : deceased ? `${name} (verstorben)` : name}
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 font-semibold text-fg ${deceased ? "opacity-60 grayscale" : ""}`}
    >
      {own ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img loading="lazy" decoding="async" src={own} alt={deceased ? `${name} (verstorben)` : name} draggable={false} className="h-full w-full object-cover" />
      ) : (
        <Silhouette />
      )}
    </div>
  );
  if (!deceased) return circle;
  const mark = Math.max(14, Math.round(size * 0.36));
  return (
    <span className="relative inline-flex shrink-0" title="Verstorben">
      {circle}
      <span
        aria-hidden
        style={{ width: mark, height: mark, fontSize: Math.round(mark * 0.62) }}
        className="absolute -bottom-0.5 -right-0.5 flex items-center justify-center rounded-full border border-line bg-surface font-serif leading-none text-fg-soft"
      >
        †
      </span>
    </span>
  );
}
