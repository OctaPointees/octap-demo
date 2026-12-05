import type { OctaPointClient } from "@octap/sdk";

import { formatVnd } from "@/lib/money";
import { formatPoints } from "@/lib/points";

/** What `getMemberLevel` answers (@octap/sdk doesn't export the type itself). */
export type MemberLevelProgress = Awaited<ReturnType<OctaPointClient["getMemberLevel"]>>;

type Rule = NonNullable<MemberLevelProgress["progress"]>["rule"];

/** What the account page's level card shows; `null` hides the card. */
export interface LevelCard {
  /** The customer's level, or `null` before they reach the first one. */
  level: {
    id: string;
    name: string;
    boost: string | null;
    setByStore: boolean;
    /** Its place among the business's levels, 0 for the lowest; `null` if the list couldn't be read. */
    rank: number | null;
  } | null;
  /** How far the next level is; `null` while levels aren't counted (set by hand, or by the store's own code). */
  progress: {
    /** What counts so far, in the rule's unit: "1,250 points", "1.500.000 ₫", "3 orders". */
    total: string;
    /** `null` at the highest level. */
    next: {
      name: string;
      boost: string | null;
      target: string;
      remaining: string;
      percent: number;
    } | null;
    /** "Purchases since 6 Dec 2026 count", when only recent ones do. */
    window: string | null;
    /** "Level reviewed on 6 Dec 2027", when the customer may move down. */
    review: string | null;
  } | null;
  /**
   * True while OctaP's level worker hasn't caught up: what counts already passes a level above the
   * customer's own (the next level OctaP names is more than one step up), so the level is about to move.
   */
  updating: boolean;
}

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });

/** A count in the rule's unit. */
export function formatRuleAmount(rule: Rule, value: number): string {
  switch (rule) {
    case "MONEY_SPENT":
      return formatVnd(value);
    case "PURCHASE_COUNT":
      return `${formatPoints(value)} ${value === 1 ? "order" : "orders"}`;
    default:
      return `${formatPoints(value)} points`;
  }
}

/** A level's boost on earns, such as "1.5x points"; `null` for none (1x). */
export function formatBoost(multiplierBps: number): string | null {
  if (multiplierBps <= 10_000) return null;
  return `${Number((multiplierBps / 10_000).toFixed(2))}x points`;
}

/**
 * Turns `getMemberLevel`'s answer into the card; `null` while the store has no levels. `levelIds` are the
 * business's levels, lowest first (`getMembership`), which rank the customer's level.
 */
export function toLevelCard(answer: MemberLevelProgress | null, levelIds: readonly string[] = []): LevelCard | null {
  if (!answer || answer.mode === "OFF") return null;
  const { level, progress } = answer;
  if (!level && !progress) return null;
  const rankOf = (id: string) => levelIds.indexOf(id);
  const currentRank = level ? rankOf(level.id) : -1;
  const nextRank = progress?.next ? rankOf(progress.next.id) : -1;
  const updating =
    level?.source !== "MANUAL" &&
    progress !== null &&
    progress.rule !== "MANUAL" &&
    nextRank > 0 &&
    (level === null || currentRank >= 0) &&
    nextRank > currentRank + 1;
  return {
    level: level
      ? {
          id: level.id,
          name: level.name,
          boost: formatBoost(level.multiplierBps),
          setByStore: level.source === "MANUAL",
          rank: levelIds.includes(level.id) ? levelIds.indexOf(level.id) : null,
        }
      : null,
    progress:
      progress && progress.rule !== "MANUAL"
        ? {
            total: formatRuleAmount(progress.rule, progress.total),
            next: progress.next
              ? {
                  name: progress.next.name,
                  boost: formatBoost(progress.next.multiplierBps),
                  target: formatRuleAmount(progress.rule, progress.next.target),
                  remaining: formatRuleAmount(progress.rule, progress.next.remaining),
                  percent:
                    progress.next.target > 0
                      ? Math.min(100, Math.max(0, Math.floor((progress.total / progress.next.target) * 100)))
                      : 100,
                }
              : null,
            window: progress.countedSince
              ? `Purchases since ${date.format(new Date(progress.countedSince))} count`
              : null,
            review: progress.nextDownCheckAt
              ? `Level reviewed on ${date.format(new Date(progress.nextDownCheckAt))}`
              : null,
          }
        : null,
    updating,
  };
}

/** The colour a level is shown in. */
export type Tier = "bronze" | "silver" | "gold" | "platinum" | "diamond" | "plain";

/** Matched in order, so "Rose Gold" is gold and "Black Diamond" is diamond. */
const TIER_WORDS: [Tier, RegExp][] = [
  ["diamond", /diamond|kim cương/],
  ["platinum", /platinum|bạch kim/],
  ["gold", /gold|vàng/],
  ["silver", /silver|bạc/],
  ["bronze", /bronze|đồng/],
];

/** A level's colour from its name ("Gold", "Hạng Vàng"); `plain` for any other name, such as "Member". */
export function tierOf(name: string): Tier {
  const lower = name.toLocaleLowerCase("vi");
  return TIER_WORDS.find(([, words]) => words.test(lower))?.[0] ?? "plain";
}

/** What the store last showed a customer, to notice when they move up. */
export interface SeenLevel {
  id: string;
  rank: number;
}

/**
 * The level the customer just moved up to, or `null`. Only a known level above the one last seen counts:
 * the first visit, a move down and an unranked level notify nobody.
 */
export function levelUp(seen: SeenLevel | null, card: LevelCard | null): LevelCard["level"] {
  const level = card?.level ?? null;
  if (!seen || !level || level.rank === null || level.id === seen.id) return null;
  return level.rank > seen.rank ? level : null;
}
