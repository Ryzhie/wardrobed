import { useEffect, useMemo, useState } from "react";
import {
  BookmarkPlus,
  HeartHandshake,
  Info,
  Plus,
  Sparkles,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import type {
  Category,
  ColorFamily,
  Item,
  ItemContext,
  LearningProfile,
  RuleSet,
  Subcategory,
  WearRecord,
  WeatherMode,
  WishlistItem,
} from "../types";
import { CATEGORY_LABELS, COLOR_META, SUBCATEGORY_LABELS } from "../data/items";
import {
  SUBCATEGORIES_BY_CATEGORY,
  WISHLIST_CONTEXTS,
  countNewOutfitsForDraft,
  defaultWishlistDraft,
  defaultWishlistName,
  simulateWishlistItem,
  wishlistDraftToItem,
  type GapFill,
  type WishlistDraft,
} from "../lib/gaps";
import { ItemImage } from "./ItemImage";
import { OutfitPreview } from "./OutfitPreview";

const CATEGORY_ORDER: Category[] = ["top", "bottom", "layer", "accessory"];
const WARMTH_ORDER: Array<1 | 2 | 3 | 4 | 5> = [1, 2, 3, 4, 5];

const DEFAULT_WARMTH: Record<Subcategory, 1 | 2 | 3 | 4 | 5> = {
  shirt: 2,
  polo: 3,
  jumper: 4,
  sweatshirt: 4,
  tshirt: 1,
  longsleeve: 2,
  trousers: 3,
  jeans: 3,
  joggers: 3,
  shorts: 1,
  jacket: 3,
  hoodie: 4,
  puffer: 5,
  trackjacket: 2,
  tie: 1,
};

const QUICK_PICKS: Array<{ label: string; draft: WishlistDraft }> = [
  { label: "Navy jumper", draft: defaultWishlistDraft() },
  {
    label: "White shirt",
    draft: { name: "White shirt", category: "top", subcategory: "shirt", color: "white", warmth: 2, contexts: ["dress", "out"] },
  },
  {
    label: "Grey jumper",
    draft: { name: "Grey jumper", category: "top", subcategory: "jumper", color: "grey", warmth: 4, contexts: ["dress", "out"] },
  },
  {
    label: "Navy hoodie",
    draft: { name: "Navy hoodie", category: "layer", subcategory: "hoodie", color: "navy", warmth: 4, contexts: ["home", "out"] },
  },
  {
    label: "Black smart trousers",
    draft: {
      name: "Black smart trousers",
      category: "bottom",
      subcategory: "trousers",
      color: "black",
      warmth: 3,
      contexts: ["dress", "out"],
      uniform: ["smart"],
      smartCasual: true,
    },
  },
  {
    label: "Extra tie",
    draft: { name: "Plain burgundy tie", category: "accessory", subcategory: "tie", color: "burgundy", warmth: 1, contexts: ["dress"] },
  },
];

function contextLabel(context: ItemContext, rules: RuleSet): string {
  if (context === "home") return "Home";
  if (context === "out") return "Out";
  if (rules.dressPack === "uniform") return "At school";
  if (rules.dressPack === "smart") return "Smart casual";
  return "Dress code";
}

function dressHint(draft: WishlistDraft, rules: RuleSet): string | null {
  if (!draft.contexts.includes("dress")) return null;
  if (rules.dressPack === null) {
    return "No dress-code pack is on — this piece will only count for home and out.";
  }
  if (rules.dressPack === "uniform") {
    if (draft.category === "top" && !["shirt", "polo", "jumper"].includes(draft.subcategory)) {
      return "School days only use collared shirts, polos and jumpers as tops — this piece will only count for home and out.";
    }
    if (draft.category === "bottom" && draft.subcategory !== "trousers") {
      return "School days only use trousers — this piece will only count for home and out.";
    }
    if (draft.category === "layer" && ["hoodie", "trackjacket"].includes(draft.subcategory)) {
      return "Hoodies and track jackets don't pass the school dress code — this layer will only count for home and out.";
    }
    if (draft.category === "accessory" && draft.subcategory !== "tie") {
      return "School days only use ties as accessories — this piece will only count for home and out.";
    }
    return null;
  }
  if (draft.category === "top" && !["shirt", "polo", "jumper"].includes(draft.subcategory)) {
    return "Smart-casual days use collared shirts, polos or jumpers — this piece will only count for home and out.";
  }
  if (draft.category === "bottom" && !["trousers", "jeans"].includes(draft.subcategory)) {
    return "Smart-casual days use smart trousers or dark denim — this piece will only count for home and out.";
  }
  if (draft.category === "layer" && ["hoodie", "trackjacket"].includes(draft.subcategory)) {
    return "Hoodies and track jackets don't fit smart-casual days — this layer will only count for home and out.";
  }
  if (draft.category === "accessory") {
    return "The Smart casual pack doesn't use ties — this piece won't add dress-code looks.";
  }
  return null;
}

function fillIcon(kind: GapFill["kind"]) {
  if (kind === "orphan") return <HeartHandshake size={15} aria-hidden />;
  if (kind === "bottleneck") return <TriangleAlert size={15} aria-hidden />;
  return <Sparkles size={15} aria-hidden />;
}

function sameDraft(a: WishlistDraft, b: WishlistDraft): boolean {
  return (
    a.category === b.category &&
    a.subcategory === b.subcategory &&
    a.color === b.color &&
    a.warmth === b.warmth &&
    a.contexts.length === b.contexts.length &&
    a.contexts.every((context) => b.contexts.includes(context)) &&
    (a.uniform ?? []).join(",") === (b.uniform ?? []).join(",") &&
    Boolean(a.smartCasual) === Boolean(b.smartCasual)
  );
}

export function WishlistDrawer({
  open,
  items,
  laundry,
  worn,
  weather,
  todayIso,
  learning,
  rules,
  wishlist,
  initialDraft,
  onClose,
  onSave,
  onRemove,
  onConvert,
  onAddDraft,
}: {
  open: boolean;
  items: Item[];
  laundry: string[];
  worn: Record<string, WearRecord>;
  weather: WeatherMode;
  todayIso: string;
  learning?: LearningProfile;
  rules: RuleSet;
  wishlist: WishlistItem[];
  initialDraft: WishlistDraft | null;
  onClose: () => void;
  onSave: (draft: WishlistDraft) => void;
  onRemove: (id: string) => void;
  onConvert: (item: WishlistItem) => void;
  onAddDraft: (draft: WishlistDraft) => void;
}) {
  const [draft, setDraft] = useState<WishlistDraft>(() => initialDraft ?? defaultWishlistDraft());

  useEffect(() => {
    if (!open) return;
    setDraft(initialDraft ? { ...initialDraft, contexts: [...initialDraft.contexts] } : defaultWishlistDraft());
  }, [open, initialDraft]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  const displayName = draft.name.trim() || defaultWishlistName(draft);
  const simulation = useMemo(() => {
    if (!open) return null;
    return simulateWishlistItem(
      items,
      laundry,
      worn,
      weather,
      todayIso,
      learning,
      { ...draft, name: draft.name.trim() || defaultWishlistName(draft) },
      rules,
    );
  }, [open, items, laundry, worn, weather, todayIso, learning, draft, rules]);

  const savedCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (!open) return map;
    for (const entry of wishlist) {
      map.set(entry.id, countNewOutfitsForDraft(items, laundry, weather, entry, rules).newCount);
    }
    return map;
  }, [open, wishlist, items, laundry, weather, rules]);

  if (!open) return null;

  const hint = dressHint(draft, rules);
  const previewItem = wishlistDraftToItem({ ...draft, name: displayName }, "wishlist-preview");
  const previewItems = simulation ? [...items, simulation.item] : items;

  function changeCategory(next: Category) {
    const subcategory = SUBCATEGORIES_BY_CATEGORY[next][0];
    setDraft((prev) => ({
      ...prev,
      category: next,
      subcategory,
      warmth: DEFAULT_WARMTH[subcategory],
      uniform: undefined,
      smartCasual: undefined,
      contexts:
        next === "accessory" && rules.dressPack !== null && !prev.contexts.includes("dress")
          ? ["dress"]
          : prev.contexts,
    }));
  }

  function changeSubcategory(next: Subcategory) {
    setDraft((prev) => ({
      ...prev,
      subcategory: next,
      warmth: DEFAULT_WARMTH[next],
      uniform: undefined,
      smartCasual: undefined,
    }));
  }

  function toggleContext(context: ItemContext) {
    setDraft((prev) => {
      const active = prev.contexts.includes(context);
      const next = active ? prev.contexts.filter((entry) => entry !== context) : [...prev.contexts, context];
      return { ...prev, contexts: next.length > 0 ? next : ["home", "out"] };
    });
  }

  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="drawer drawer--wishlist"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wishlist-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="drawer__head">
          <div>
            <p className="eyebrow">Wishlist sandbox</p>
            <h2 id="wishlist-title">Try a piece before you buy</h2>
            <p className="drawer__lede">
              Pick a hypothetical piece and see exactly how many new valid outfits it unlocks — no AI, no account.
            </p>
          </div>
          <button
            type="button"
            className="modal__close modal__close--static"
            onClick={onClose}
            aria-label="Close wishlist sandbox"
          >
            <X size={19} aria-hidden />
          </button>
        </header>

        <div className="drawer__body">
          <section className="wishlist-builder" aria-label="Piece details">
            <div className="wishlist-quick" role="group" aria-label="Quick picks">
              {QUICK_PICKS.map((pick) => (
                <button
                  key={pick.label}
                  type="button"
                  className={`wishlist-quick__btn ${sameDraft(draft, pick.draft) ? "is-active" : ""}`}
                  onClick={() => setDraft({ ...pick.draft, contexts: [...pick.draft.contexts] })}
                >
                  {pick.label}
                </button>
              ))}
            </div>

            <label className="field">
              <span className="field__label">Name</span>
              <input
                type="text"
                value={draft.name}
                onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
                placeholder={defaultWishlistName(draft)}
                maxLength={60}
              />
            </label>

            <div className="field">
              <span className="field__label" id="wishlist-category-label">
                Category
              </span>
              <div className="segmented" role="group" aria-labelledby="wishlist-category-label">
                {CATEGORY_ORDER.map((category) => (
                  <button
                    key={category}
                    type="button"
                    className={`segmented__btn ${draft.category === category ? "is-active" : ""}`}
                    aria-pressed={draft.category === category}
                    onClick={() => changeCategory(category)}
                  >
                    {CATEGORY_LABELS[category]}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-row">
              <label className="field">
                <span className="field__label">Type</span>
                <select
                  value={draft.subcategory}
                  onChange={(event) => changeSubcategory(event.target.value as Subcategory)}
                >
                  {SUBCATEGORIES_BY_CATEGORY[draft.category].map((subcategory) => (
                    <option key={subcategory} value={subcategory}>
                      {SUBCATEGORY_LABELS[subcategory]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field__label">Colour</span>
                <select
                  value={draft.color}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      color: event.target.value as ColorFamily,
                      uniform: undefined,
                      smartCasual: undefined,
                    }))
                  }
                >
                  {(Object.keys(COLOR_META) as ColorFamily[]).map((color) => (
                    <option key={color} value={color}>
                      {COLOR_META[color].label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="field">
              <span className="field__label" id="wishlist-warmth-label">
                Warmth · {draft.warmth}/5
              </span>
              <div className="segmented segmented--warmth" role="group" aria-labelledby="wishlist-warmth-label">
                {WARMTH_ORDER.map((warmth) => (
                  <button
                    key={warmth}
                    type="button"
                    className={`segmented__btn ${draft.warmth === warmth ? "is-active" : ""}`}
                    aria-pressed={draft.warmth === warmth}
                    onClick={() => setDraft((prev) => ({ ...prev, warmth }))}
                  >
                    {warmth}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span className="field__label" id="wishlist-contexts-label">
                Where it&apos;s worn
              </span>
              <div className="segmented segmented--contexts" role="group" aria-labelledby="wishlist-contexts-label">
                {WISHLIST_CONTEXTS.map((context) => {
                  const active = draft.contexts.includes(context);
                  return (
                    <button
                      key={context}
                      type="button"
                      className={`segmented__btn ${active ? "is-active" : ""}`}
                      aria-pressed={active}
                      onClick={() => toggleContext(context)}
                    >
                      {contextLabel(context, rules)}
                    </button>
                  );
                })}
              </div>
            </div>

            {hint && (
              <p className="wishlist-hint">
                <Info size={14} aria-hidden /> {hint}
              </p>
            )}
          </section>

          <section className="wishlist-result" aria-live="polite" aria-label="Simulation result">
            {simulation && (
              <>
                <div className="wishlist-result__head">
                  <div className="wishlist-result__roi">
                    <span className="wishlist-result__plus">+{simulation.newCount}</span>
                    <span className="wishlist-result__unit">
                      new outfit{simulation.newCount === 1 ? "" : "s"}
                    </span>
                  </div>
                  <span className="wishlist-result__tile" aria-hidden>
                    <ItemImage item={previewItem} />
                  </span>
                </div>

                <div className="wishlist-result__pools">
                  {simulation.byPool.dressFormal > 0 && (
                    <span className="chip chip--ink">Formal {simulation.byPool.dressFormal}</span>
                  )}
                  {simulation.byPool.dressSmart > 0 && (
                    <span className="chip chip--ink">Smart {simulation.byPool.dressSmart}</span>
                  )}
                  {simulation.byPool.dressSmartCasual > 0 && (
                    <span className="chip chip--ink">Smart-casual {simulation.byPool.dressSmartCasual}</span>
                  )}
                  {simulation.byPool.home > 0 && <span className="chip">Home {simulation.byPool.home}</span>}
                  {simulation.byPool.out > 0 && <span className="chip">Out {simulation.byPool.out}</span>}
                  {simulation.newCount === 0 && <span className="chip chip--warn">No new looks</span>}
                </div>

                <p className="wishlist-result__reason">{simulation.reason}</p>

                {simulation.fillsGaps.length > 0 ? (
                  <div className="wishlist-fills">
                    <p className="wishlist-fills__label">Gaps it fills</p>
                    <ul className="wishlist-fills__list">
                      {simulation.fillsGaps.map((fill) => (
                        <li key={`${fill.kind}:${fill.id}`} className={`wishlist-fill wishlist-fill--${fill.kind}`}>
                          <span className="wishlist-fill__icon">{fillIcon(fill.kind)}</span>
                          <span className="wishlist-fill__text">
                            <strong>{fill.label}</strong>
                            <span>{fill.detail}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="wishlist-result__empty-fills">
                    {simulation.newCount > 0
                      ? "Adds new combinations but doesn't match a named gap."
                      : "No new valid outfits with the current clean wardrobe and weather — try another colour, warmth or context."}
                  </p>
                )}

                {simulation.newOutfits.length > 0 && (
                  <div className="wishlist-examples">
                    <p className="wishlist-fills__label">Example new looks</p>
                    <div className="look-preview-grid">
                      {simulation.newOutfits.slice(0, 4).map((outfit) => (
                        <OutfitPreview key={outfit.id} outfit={outfit} items={previewItems} />
                      ))}
                    </div>
                  </div>
                )}

                <div className="wishlist-result__actions">
                  <button type="button" className="btn btn--primary" onClick={() => onSave(draft)}>
                    <BookmarkPlus size={16} aria-hidden /> Save to wishlist
                  </button>
                  <button type="button" className="btn btn--secondary" onClick={() => onAddDraft(draft)}>
                    <Plus size={16} aria-hidden /> Add to wardrobe
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="wishlist-saved" aria-label="Saved wishlist">
            <div className="wishlist-saved__head">
              <h3>Saved wishlist</h3>
              <span className={`count-badge ${wishlist.length > 0 ? "is-active" : ""}`}>{wishlist.length}</span>
            </div>
            {wishlist.length === 0 ? (
              <p className="wishlist-saved__empty">
                Nothing saved yet — try a piece above and save it to compare later.
              </p>
            ) : (
              <ul className="wishlist-list">
                {wishlist.map((entry) => {
                  const count = savedCounts.get(entry.id) ?? 0;
                  const tileItem = wishlistDraftToItem(entry, `wish-${entry.id}`);
                  return (
                    <li key={entry.id} className="wishlist-row" data-wishlist-id={entry.id}>
                      <span className="wishlist-row__tile" aria-hidden>
                        <ItemImage item={tileItem} />
                      </span>
                      <div className="wishlist-row__text">
                        <p className="wishlist-row__name">{entry.name}</p>
                        <p className="wishlist-row__meta">
                          {CATEGORY_LABELS[entry.category]} · {SUBCATEGORY_LABELS[entry.subcategory]} ·{" "}
                          {COLOR_META[entry.color].label} · warmth {entry.warmth}/5 ·{" "}
                          {entry.contexts.map((context) => contextLabel(context, rules)).join(" + ")}
                        </p>
                        <p className="wishlist-row__roi">
                          <Sparkles size={13} aria-hidden /> +{count} new outfit{count === 1 ? "" : "s"}
                        </p>
                      </div>
                      <div className="wishlist-row__actions">
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() =>
                            setDraft({
                              name: entry.name,
                              category: entry.category,
                              subcategory: entry.subcategory,
                              color: entry.color,
                              warmth: entry.warmth,
                              contexts: [...entry.contexts],
                              uniform: entry.uniform ? [...entry.uniform] : undefined,
                              smartCasual: entry.smartCasual,
                            })
                          }
                          aria-label={`Try ${entry.name} in the sandbox`}
                        >
                          Try
                        </button>
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          onClick={() => onConvert(entry)}
                          aria-label={`Add ${entry.name} to wardrobe`}
                        >
                          <Plus size={14} aria-hidden /> Add to wardrobe
                        </button>
                        <button
                          type="button"
                          className="btn btn--icon btn--sm"
                          onClick={() => onRemove(entry.id)}
                          aria-label={`Remove ${entry.name} from wishlist`}
                          title="Remove from wishlist"
                        >
                          <Trash2 size={15} aria-hidden />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <footer className="drawer__foot">
          <p>
            Simulations run on this device against your clean wardrobe — deterministic, no AI, no account. Saved
            pieces stay on this device.
          </p>
        </footer>
      </aside>
    </div>
  );
}
