// Ein Zeichen je Art von Wert, gleich im Charakterbogen und beim Würfeln
import { GraduationCap, PersonStanding, Swords, WandSparkles } from "lucide-react";

export const STAT_ICONS = { Attribut: PersonStanding, Talent: GraduationCap, Kampf: Swords, Zauber: WandSparkles } as const;
