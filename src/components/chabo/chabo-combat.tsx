"use client";

// Kampfkarte im Charakterbogen: die Kampftalente mit Angriff, Abwehr und Härte samt Rechenweg (Regeln: lib/combat.ts)
import { attackValue, canBite, COMBAT_TALENTS, defenseValue, DODGE_TALENT, hardnessOf, isCombatTalent, type CombatValue, type Fighter } from "@/lib/combat";
import { TALENT_BONUS_MAX, TALENT_BONUS_MIN, type TalentRow } from "@/lib/sheet-rules";

const grid = "grid grid-cols-[minmax(0,1fr)_2.25rem_3.75rem_4rem] items-center gap-x-2.5 @xl:grid-cols-[minmax(0,1fr)_4rem_6rem_5.5rem] @xl:gap-x-5";

export function ChaboCombat({
  rows,
  fighter,
  editing,
  errors,
  onBonus,
  className,
  inputClass,
  children,
}: {
  rows: TalentRow[];
  fighter: Fighter;
  editing: boolean;
  errors: Record<string, string>;
  onBonus: (slug: string, value: string) => void;
  className: string;
  inputClass: string;
  // Punktestand der Talente (beim Bearbeiten)
  children?: React.ReactNode;
}) {
  const order = COMBAT_TALENTS.map((t) => t.name);
  const shown = rows
    .filter((t) => isCombatTalent(t.name) && (t.name !== "Biss" || canBite(fighter.race)))
    .sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const hardness = hardnessOf(fighter);
  // „Grundwert 50 + Ausweichen 30 + Wesen 60“
  const sum = (value: CombatValue) => value.parts.map((p) => `${p.label} ${p.value}`).join(" + ");

  return (
    <section aria-label="Kampf" className={className}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-serif text-xl text-fg">Kampf</h2>
        {children}
      </div>
      <p className="text-xs text-muted">Beim Angriff würfelst du W100 und zählst deinen Angriff dazu. Er muss die Abwehr des Ziels übertreffen.</p>
      <div className="flex flex-col">
        <div className={`${grid} border-b border-line pb-2 text-xs font-medium text-muted`}>
          <span>Talent</span>
          <span className="text-center">Basis</span>
          <span className="text-center">Bonus</span>
          <span className="text-right">Im Kampf</span>
        </div>
        <ul>
          {shown.map((t) => {
            const dodge = t.name === DODGE_TALENT;
            const value = t.total === null ? null : dodge ? defenseValue(t.total, fighter) : attackValue(t.name, t.total, fighter);
            return (
              <li key={t.slug} className={`${grid} border-b border-line py-3`}>
                <p className="min-w-0 text-[15px] leading-snug text-fg @4xl:text-sm">{t.name}</p>
                <span className="text-center text-base text-fg-soft">{t.basis ?? "–"}</span>
                {editing ? (
                  <input type="number" inputMode="numeric" min={TALENT_BONUS_MIN} max={TALENT_BONUS_MAX} value={t.bonus ?? ""} placeholder="0" aria-label={`Bonus ${t.name}`} aria-invalid={Boolean(errors[t.slug])} title={errors[t.slug]} onChange={(e) => onBonus(t.slug, e.target.value)} className={inputClass} />
                ) : (
                  <span className={`text-center text-base ${t.bonus ? "font-medium text-accent" : "text-muted"}`}>{t.bonus ? `${t.bonus > 0 ? "+" : "−"}${Math.abs(t.bonus)}` : "–"}</span>
                )}
                <span className="flex flex-col items-end">
                  <span className="font-serif text-3xl leading-none text-fg @4xl:text-2xl">{value?.total ?? "–"}</span>
                  <span className="mt-1 text-[11px] text-muted">{dodge ? "Abwehr" : "Angriff"}</span>
                </span>
                {/* Der Rechenweg steht über die ganze Breite, sonst wird er am Handy gequetscht */}
                <p className="col-span-full mt-1.5 text-xs leading-relaxed text-muted">{value ? sum(value) : "Es fehlen Attribute."}</p>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center justify-between gap-3 pt-3">
          <div className="min-w-0">
            <p className="text-[15px] leading-snug text-fg @4xl:text-sm">Härte</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">So viel steckst du weg: Sie zählt nicht als Treffer, auch wenn ein Angriff über deiner Abwehr liegt.</p>
          </div>
          <span className="shrink-0 font-serif text-3xl leading-none text-fg @4xl:text-2xl">{hardness}</span>
        </div>
      </div>
    </section>
  );
}
