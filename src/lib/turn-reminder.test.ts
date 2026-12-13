import { describe, expect, it } from "vitest";
import { lastOwnWriter, type ReminderEntry } from "./turn-reminder";

const entry = (name: string, owner: string, extra: Partial<ReminderEntry> = {}): ReminderEntry => ({
  kind: "entry",
  mask_id: null,
  branch_id: null,
  character: { name, avatar_url: `${name}.webp`, owner_id: owner },
  ...extra,
});

describe("lastOwnWriter", () => {
  it("nimmt den zuletzt schreibenden eigenen Charakter samt Strang", () => {
    const entries = [entry("Jade", "sie"), entry("Nicholas", "ich", { branch_id: "b1" }), entry("Lucian", "ich")];
    expect(lastOwnWriter(entries, "ich", [])).toEqual({ name: "Nicholas", avatarUrl: "Nicholas.webp", branchId: "b1" });
  });

  it("verrät bei verborgenen Beiträgen nur das Profil", () => {
    const entries = [entry("Nicholas", "ich", { mask_id: "m1", character: null })];
    expect(lastOwnWriter(entries, "ich", [{ id: "m1", label: "Der Fremde" }])).toEqual({ name: "Der Fremde", avatarUrl: null, branchId: null });
  });

  it("überspringt Kapitel und fremde Masken, Erzähltes bleibt ohne Charakter", () => {
    const entries = [
      entry("Lucian", "ich", { kind: "chapter" }),
      entry("Jade", "sie", { mask_id: "fremd", character: null }),
      entry("Lucian", "ich", { kind: "narrator" }),
    ];
    expect(lastOwnWriter(entries, "ich", [])).toEqual({ name: "Erzähler:in", avatarUrl: null, branchId: null });
  });

  it("gibt nichts zurück, wenn man noch nicht geschrieben hat", () => {
    expect(lastOwnWriter([entry("Jade", "sie")], "ich", [])).toBeNull();
  });
});
