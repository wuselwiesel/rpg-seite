import Link from "next/link";
import type { DeathInfo } from "@/lib/character-death";

// Lebensdaten eines verstorbenen Charakters (Profil, Wiki): Todestag, Szene, Umstände
export function DeathRecord({ info, className = "" }: { info: DeathInfo | null; className?: string }) {
  return (
    <div className={`mt-2 inline-flex max-w-full flex-col gap-0.5 rounded-xl border border-line bg-surface-2/50 px-3.5 py-2 ${className}`}>
      <p className="font-serif text-base text-fg-soft">
        † {info?.date ?? "Verstorben"}
        {info?.storyId && info.storyTitle && (
          <>
            <span className="text-muted"> in </span>
            <Link href={`/story/${info.storyId}`} className="underline decoration-line underline-offset-4 transition hover:text-accent">
              {info.storyTitle}
            </Link>
          </>
        )}
      </p>
      {info?.note && <p className="font-serif text-sm italic leading-relaxed text-muted">{info.note}</p>}
    </div>
  );
}
