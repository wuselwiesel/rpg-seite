import { describe, expect, it } from "vitest";
import { autoNextTurn, type TurnEntry, type TurnPost } from "./auto-turn";

const post: TurnPost = { character_id: "lucian", created_at: "2026-12-13T10:00:00Z", narrator: false };
const e = (who: string, time: string, branch: string | null = null, kind = "entry"): TurnEntry => ({
  character_id: who,
  mask_id: null,
  created_at: `2026-12-13T${time}:00Z`,
  kind,
  branch_id: branch,
});

describe("autoNextTurn", () => {
  it("nimmt im Strang die zuletzt dort Schreibende, nicht die im Hauptstrang", () => {
    // Jade schreibt im Strang, danach Dana im Hauptstrang; Nick antwortet im Strang auf Jade
    const entries = [e("jade", "23:10", "strang"), e("dana", "23:12")];
    expect(autoNextTurn(post, entries, ["nick"], "strang")).toBe("jade");
  });

  it("im Hauptstrang zählen die Beiträge der Stränge nicht", () => {
    const entries = [e("dana", "23:00"), e("jade", "23:10", "strang")];
    expect(autoNextTurn(post, entries, ["nick"], null)).toBe("dana");
  });

  it("ohne andere Schreibende im Strang schaut sie in die ganze Szene", () => {
    const entries = [e("dana", "23:12"), e("nick", "23:13", "strang")];
    expect(autoNextTurn(post, entries, ["nick"], "strang")).toBe("dana");
  });

  it("überspringt Erzählung, Kapitel und die Schreibenden selbst", () => {
    const entries = [e("dana", "20:00"), e("jade", "21:00", null, "narrator"), e("nick", "22:00"), e("lucian", "23:00", null, "chapter")];
    expect(autoNextTurn(post, entries, ["nick", "lucian"], null)).toBe("dana");
  });

  it("kennt verborgene Profile", () => {
    const entries: TurnEntry[] = [{ character_id: null, mask_id: "m1", created_at: "2026-12-13T22:00:00Z", kind: "entry", branch_id: null }];
    expect(autoNextTurn(post, entries, ["nick"], null)).toBe("mask:m1");
  });
});
