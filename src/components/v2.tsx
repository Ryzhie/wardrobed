import type { Item, ItemContext } from "../types";

/**
 * Small typed view over the optional item metadata (quantity, contexts, use
 * type, condition, flags) with sensible fallbacks for custom additions.
 */

export type V2Item = Item & {
  quantity?: number;
  contexts?: ItemContext[];
  useType?: "everyday" | "occasional";
  condition?: "like-new" | "good" | "worn";
  neglected?: boolean;
  review?: boolean;
  photoPending?: boolean;
};

export function asV2(item: Item): V2Item {
  return item as V2Item;
}

export function itemQty(item: Item): number {
  const qty = asV2(item).quantity;
  return Number.isFinite(qty) && (qty as number) > 1 ? Math.floor(qty as number) : 1;
}

export function itemContexts(item: Item): ItemContext[] {
  const v2 = asV2(item);
  if (v2.contexts && v2.contexts.length > 0) return v2.contexts;
  return (item.uniform?.length ?? 0) > 0 ? ["dress"] : ["home", "out"];
}

export function itemUseType(item: Item): "everyday" | "occasional" {
  const v2 = asV2(item);
  if (v2.useType) return v2.useType;
  const contexts = itemContexts(item);
  return contexts.includes("out") && !contexts.includes("home") ? "occasional" : "everyday";
}

export const CONDITION_LABELS: Record<NonNullable<V2Item["condition"]>, string> = {
  "like-new": "Like new",
  good: "Good",
  worn: "Worn",
};

export function itemCondition(item: Item): NonNullable<V2Item["condition"]> | null {
  return asV2(item).condition ?? null;
}

export const CONTEXT_LABELS: Record<ItemContext, string> = {
  home: "Home",
  out: "Out",
  dress: "Dress code",
};

/** Small flag badges: neglected / review / photo pending. */
export function FlagBadges({ item, withLabels = true }: { item: Item; withLabels?: boolean }) {
  const v2 = asV2(item);
  const flags: Array<{ cls: string; label: string; title: string }> = [];
  if (v2.neglected) {
    flags.push({
      cls: "badge--neglected",
      label: "Neglected",
      title: "Hardly worn — the engine gives this piece a gentle nudge in picks",
    });
  }
  if (v2.review) {
    flags.push({
      cls: "badge--review",
      label: "Review",
      title: "Possible removal — re-check before keeping",
    });
  }
  if (v2.photoPending) {
    flags.push({
      cls: "badge--photo",
      label: "Photo pending",
      title: "No photo yet — colour tile shown",
    });
  }
  if (flags.length === 0) return null;
  return (
    <>
      {flags.map((flag) => (
        <span key={flag.cls} className={`badge ${flag.cls}`} title={flag.title}>
          {withLabels ? flag.label : "•"}
        </span>
      ))}
    </>
  );
}

export function QtyBadge({ item }: { item: Item }) {
  const qty = itemQty(item);
  if (qty <= 1) return null;
  return (
    <span className="badge badge--qty" title={`${qty} identical pieces of this item`}>
      ×{qty}
    </span>
  );
}

export function ConditionChip({ item }: { item: Item }) {
  const condition = itemCondition(item);
  if (!condition) return null;
  return (
    <span className={`badge badge--condition badge--condition-${condition}`} title="Condition">
      {CONDITION_LABELS[condition]}
    </span>
  );
}

export function useTypeLabel(useType: "everyday" | "occasional"): string {
  return useType === "everyday" ? "Everyday" : "Occasional";
}

export type V2Insights = {
  physicalPieces: number;
  tiesSplit: number;
  everydayCount: number;
  occasionalCount: number;
  neglected: Array<{ item: Item; combos: number; suggestion: string }>;
  reviewItems: Array<{ item: Item; note: string }>;
  conditionChecks: Array<{ item: Item; condition: string; note: string }>;
};

export function deriveV2(items: Item[]): V2Insights {
  const physicalPieces = items.reduce((total, item) => total + itemQty(item), 0);
  const ties = items.filter((item) => item.tie);
  const everydayCount = items.filter((item) => itemUseType(item) === "everyday").length;
  const occasionalCount = items.filter((item) => itemUseType(item) === "occasional").length;
  const neglected = items
    .filter((item) => asV2(item).neglected)
    .map((item) => ({
      item,
      combos: 0,
      suggestion: "Shuffle Today until it surfaces, wear it once, then log the wear to keep it in rotation.",
    }));
  const reviewItems = items
    .filter((item) => asV2(item).review)
    .map((item) => ({ item, note: "Possible removal — re-check before keeping." }));
  const conditionChecks = items
    .filter((item) => itemCondition(item) === "worn")
    .map((item) => ({
      item,
      condition: "worn",
      note: "Worn — check for fading, thinning fabric and fit at the next wash.",
    }));
  return {
    physicalPieces,
    tiesSplit: ties.length,
    everydayCount,
    occasionalCount,
    neglected,
    reviewItems,
    conditionChecks,
  };
}
