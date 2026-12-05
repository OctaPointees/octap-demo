import { describe, expect, it } from "vitest";

import { formatBoost, formatRuleAmount, levelUp, tierOf, toLevelCard, type MemberLevelProgress } from "./membership";

const silver = {
  id: "l1",
  name: "Silver",
  source: "AUTOMATIC" as const,
  reachedAt: null,
  multiplierBps: 15_000,
};

function answer(overrides: Partial<MemberLevelProgress> = {}): MemberLevelProgress {
  return {
    mode: "OCTAP",
    level: silver,
    progress: {
      rule: "POINTS_EARNED",
      total: 1_250,
      countedSince: null,
      next: {
        id: "l2",
        name: "Gold",
        target: 5_000,
        remaining: 3_750,
        multiplierBps: 20_000,
      },
      nextDownCheckAt: null,
    },
    ...overrides,
  };
}

describe("toLevelCard", () => {
  it("hides the card while the store has no levels, or the level can't be read", () => {
    expect(toLevelCard(null)).toBeNull();
    expect(toLevelCard(answer({ mode: "OFF" }))).toBeNull();
    expect(toLevelCard(answer({ level: null, progress: null }))).toBeNull();
  });

  it("shows the level, its boost and how far the next level is", () => {
    expect(toLevelCard(answer())).toEqual({
      level: { id: "l1", name: "Silver", boost: "1.5x points", setByStore: false, rank: null },
      progress: {
        total: "1,250 points",
        next: {
          name: "Gold",
          boost: "2x points",
          target: "5,000 points",
          remaining: "3,750 points",
          percent: 25,
        },
        window: null,
        review: null,
      },
    });
  });

  it("shows progress before the first level", () => {
    const card = toLevelCard(answer({ level: null }));
    expect(card?.level).toBeNull();
    expect(card?.progress?.next?.name).toBe("Gold");
  });

  it("says when the customer is at the highest level", () => {
    const base = answer();
    const card = toLevelCard(answer({ progress: { ...base.progress!, next: null } }));
    expect(card?.progress).toMatchObject({ total: "1,250 points", next: null });
  });

  it("shows no progress when levels are set by hand or by the store's own code", () => {
    const base = answer();
    expect(toLevelCard(answer({ progress: { ...base.progress!, rule: "MANUAL" } }))?.progress).toBeNull();
    expect(toLevelCard(answer({ mode: "OWN_CODE", progress: null }))).toMatchObject({
      level: { name: "Silver" },
      progress: null,
    });
  });

  it("marks a level the store set by hand", () => {
    expect(toLevelCard(answer({ level: { ...silver, source: "MANUAL" } }))?.level?.setByStore).toBe(true);
  });

  it("names the counting window and the next review", () => {
    const base = answer();
    const card = toLevelCard(
      answer({
        progress: {
          ...base.progress!,
          countedSince: "2026-01-15T00:00:00Z",
          nextDownCheckAt: "2027-01-15T00:00:00Z",
        },
      }),
    );
    expect(card?.progress?.window).toBe("Purchases since 15 Jan 2026 count");
    expect(card?.progress?.review).toBe("Level reviewed on 15 Jan 2027");
  });

  it("keeps the bar between 0 and 100%", () => {
    const base = answer();
    const over = {
      ...base.progress!,
      total: 9_000,
      next: { ...base.progress!.next!, target: 5_000, remaining: 0 },
    };
    expect(toLevelCard(answer({ progress: over }))?.progress?.next?.percent).toBe(100);
  });
});

describe("formatRuleAmount", () => {
  it("uses the rule's unit", () => {
    expect(formatRuleAmount("POINTS_EARNED", 1_000)).toBe("1,000 points");
    expect(formatRuleAmount("MONEY_SPENT", 1_500_000)).toMatch(/^1\.500\.000\s₫$/);
    expect(formatRuleAmount("PURCHASE_COUNT", 1)).toBe("1 order");
    expect(formatRuleAmount("PURCHASE_COUNT", 3)).toBe("3 orders");
  });
});

describe("formatBoost", () => {
  it("shows extra points only above 1x", () => {
    expect(formatBoost(10_000)).toBeNull();
    expect(formatBoost(12_500)).toBe("1.25x points");
    expect(formatBoost(20_000)).toBe("2x points");
  });
});

describe("tierOf", () => {
  it("colours a level by the metal in its name", () => {
    expect(tierOf("Gold")).toBe("gold");
    expect(tierOf("Hạng Vàng")).toBe("gold");
    expect(tierOf("SILVER")).toBe("silver");
    expect(tierOf("Bạch Kim")).toBe("platinum");
    expect(tierOf("Black Diamond")).toBe("diamond");
    expect(tierOf("Đồng")).toBe("bronze");
  });

  it("shows any other name plain", () => {
    expect(tierOf("Member")).toBe("plain");
    expect(tierOf("VIP")).toBe("plain");
  });
});

describe("levelUp", () => {
  const levels = ["l0", "l1", "l2"];
  const at = (id: string) =>
    toLevelCard(answer({ level: { ...silver, id, name: id === "l2" ? "Gold" : "Silver" } }), levels);

  it("ranks the level among the business's levels", () => {
    expect(at("l1")?.level?.rank).toBe(1);
    expect(toLevelCard(answer())?.level?.rank).toBeNull();
  });

  it("announces a move to a higher level", () => {
    expect(levelUp({ id: "l1", rank: 1 }, at("l2"))?.name).toBe("Gold");
    expect(levelUp({ id: "none", rank: -1 }, at("l1"))?.name).toBe("Silver");
  });

  it("stays quiet on the first visit, the same level, a move down or an unranked level", () => {
    expect(levelUp(null, at("l2"))).toBeNull();
    expect(levelUp({ id: "l2", rank: 2 }, at("l2"))).toBeNull();
    expect(levelUp({ id: "l2", rank: 2 }, at("l1"))).toBeNull();
    expect(levelUp({ id: "l0", rank: 0 }, toLevelCard(answer()))).toBeNull();
  });
});
