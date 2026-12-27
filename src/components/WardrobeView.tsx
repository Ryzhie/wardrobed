import { useEffect, useMemo, useState } from "react";
import { Plus, Search, SlidersHorizontal, X } from "lucide-react";
import type { Category, Item, RuleSet } from "../types";
import { CATEGORY_LABELS, SUBCATEGORY_LABELS } from "../data/items";
import { hasUniformRole, isUniformSafe } from "../lib/outfits";
import { itemContexts, itemQty, itemUseType } from "./v2";
import { ItemCard } from "./ItemCard";

export type DressFilter = "all" | "uniform" | "formal" | "smart" | "casual" | "laundry";
export type CategoryFilter = "all" | Category;
export type UseTypeFilter = "all" | "everyday" | "occasional";

export type WardrobePreset = {
  dress?: DressFilter;
  category?: CategoryFilter;
  nonce: number;
};

const USE_TYPE_FILTERS: Array<{ value: UseTypeFilter; label: string }> = [
  { value: "all", label: "All use" },
  { value: "everyday", label: "Everyday" },
  { value: "occasional", label: "Occasional" },
];

const CATEGORY_FILTERS: Array<{ value: CategoryFilter; label: string }> = [
  { value: "all", label: "Everything" },
  { value: "top", label: "Tops" },
  { value: "bottom", label: "Bottoms" },
  { value: "layer", label: "Layers" },
  { value: "accessory", label: "Accessories" },
];

function dressFiltersFor(rules: RuleSet): Array<{ value: DressFilter; label: string }> {
  const list: Array<{ value: DressFilter; label: string }> = [{ value: "all", label: "All pieces" }];
  if (rules.dressPack === "uniform") {
    list.push({ value: "uniform", label: "Uniform-safe" });
    list.push({ value: "formal", label: "Formal pieces" });
    list.push({ value: "smart", label: "Smart pieces" });
  } else if (rules.dressPack === "smart") {
    list.push({ value: "smart", label: "Smart casual" });
  }
  list.push({ value: "casual", label: "Casual pool" });
  list.push({ value: "laundry", label: "In laundry" });
  return list;
}

function matchesDress(item: Item, filter: DressFilter, rules: RuleSet, laundry: string[]): boolean {
  switch (filter) {
    case "all":
      return true;
    case "uniform":
      return isUniformSafe(item);
    case "formal":
      return rules.dressPack === "uniform" ? hasUniformRole(item, "formal") : item.formality === "formal";
    case "smart":
      return rules.dressPack === "uniform" ? hasUniformRole(item, "smart") : Boolean(item.smartCasual);
    case "casual": {
      const contexts = itemContexts(item);
      return contexts.includes("home") || contexts.includes("out");
    }
    case "laundry":
      return laundry.includes(item.id);
  }
}

export function WardrobeView({
  items,
  laundry,
  favorites,
  rules,
  preset,
  onOpenItem,
  onToggleLaundry,
  onToggleFavorite,
  onAddItem,
}: {
  items: Item[];
  laundry: string[];
  favorites: string[];
  rules: RuleSet;
  preset?: WardrobePreset;
  onOpenItem: (item: Item) => void;
  onToggleLaundry: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onAddItem: () => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [dress, setDress] = useState<DressFilter>("all");
  const [useType, setUseType] = useState<UseTypeFilter>("all");

  const dressFilters = useMemo(() => dressFiltersFor(rules), [rules]);

  useEffect(() => {
    if (!preset) return;
    if (preset.dress) setDress(preset.dress);
    if (preset.category) setCategory(preset.category);
    setQuery("");
  }, [preset?.nonce]);

  useEffect(() => {
    if (!dressFilters.some((option) => option.value === dress)) setDress("all");
  }, [dressFilters, dress]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((item) => {
        if (category !== "all" && item.category !== category) return false;
        if (!matchesDress(item, dress, rules, laundry)) return false;
        if (useType !== "all" && itemUseType(item) !== useType) return false;
        if (q) {
          const haystack = [
            item.id,
            item.name,
            item.shortName,
            item.colorLabel,
            SUBCATEGORY_LABELS[item.subcategory],
            CATEGORY_LABELS[item.category],
            ...item.tags,
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.custom !== b.custom) return a.custom ? 1 : -1;
        return a.n - b.n;
      });
  }, [items, laundry, category, dress, useType, query, rules]);

  const physicalPieces = items.reduce((total, item) => total + itemQty(item), 0);
  const uniformSafe = items.filter(isUniformSafe).length;
  const smartCasual = items.filter((item) => item.smartCasual).length;
  const tiesCount = items.filter((item) => item.category === "accessory" && item.subcategory === "tie").length;
  const inLaundry = items.filter((item) => laundry.includes(item.id)).length;
  const hasFilters = query.trim() !== "" || category !== "all" || dress !== "all" || useType !== "all";

  function clearFilters() {
    setQuery("");
    setCategory("all");
    setDress("all");
    setUseType("all");
  }

  return (
    <div className="view wardrobe-view">
      <header className="view-header">
        <div className="view-header__copy">
          <h1 className="display-title">
            Your wardrobe<span className="display-title__dot">.</span>
          </h1>
          <p className="view-header__lede">Everything in one place.</p>
          <div className="chip-row">
            <span className="chip chip--ink">{items.length} pieces · {physicalPieces} physical</span>
            {rules.dressPack === "uniform" && <span className="chip">{uniformSafe} uniform-safe</span>}
            {rules.dressPack === "smart" && <span className="chip">{smartCasual} smart-casual</span>}
            <span className="chip">{tiesCount} tie{tiesCount === 1 ? "" : "s"}</span>
            <span className={`chip ${inLaundry > 0 ? "chip--warn" : ""}`}>{inLaundry} in laundry</span>
          </div>
        </div>
        <div className="view-header__aside">
          <button type="button" className="btn btn--primary" onClick={onAddItem}>
            <Plus size={17} aria-hidden /> Add item
          </button>
        </div>
      </header>

      <div className="filter-panel">
        <label className="search-field">
          <Search size={17} aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search — white tee, black jeans, tie…"
            aria-label="Search wardrobe"
          />
          {query && (
            <button type="button" className="search-field__clear" onClick={() => setQuery("")} aria-label="Clear search">
              <X size={15} aria-hidden />
            </button>
          )}
        </label>

        <div className="filter-row">
          <span className="filter-row__label">
            <SlidersHorizontal size={14} aria-hidden /> Category
          </span>
          <div className="pill-group" role="group" aria-label="Filter by category">
            {CATEGORY_FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`filter-pill ${category === option.value ? "is-active" : ""}`}
                onClick={() => setCategory(option.value)}
                aria-pressed={category === option.value}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-row">
          <span className="filter-row__label">Dress code</span>
          <div className="pill-group" role="group" aria-label="Filter by dress code">
            {dressFilters.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`filter-pill ${dress === option.value ? "is-active" : ""}`}
                onClick={() => setDress(option.value)}
                aria-pressed={dress === option.value}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-row">
          <span className="filter-row__label">Use type</span>
          <div className="pill-group" role="group" aria-label="Filter by use type">
            {USE_TYPE_FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`filter-pill ${useType === option.value ? "is-active" : ""}`}
                onClick={() => setUseType(option.value)}
                aria-pressed={useType === option.value}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="results-bar">
        <p>
          Showing <strong>{shown.length}</strong> of {items.length} pieces
          {dress !== "all" && <> · {dressFilters.find((f) => f.value === dress)?.label}</>}
          {category !== "all" && <> · {CATEGORY_FILTERS.find((f) => f.value === category)?.label}</>}
          {useType !== "all" && <> · {USE_TYPE_FILTERS.find((f) => f.value === useType)?.label}</>}
        </p>
        {hasFilters && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={clearFilters}>
            Clear filters <X size={14} aria-hidden />
          </button>
        )}
      </div>

      {shown.length > 0 ? (
        <div className="wardrobe-grid">
          {shown.map((item) => (
            <ItemCard
              key={item.id}
              item={item}
              inLaundry={laundry.includes(item.id)}
              favorite={favorites.includes(item.id)}
              onOpen={onOpenItem}
              onToggleLaundry={onToggleLaundry}
              onToggleFavorite={onToggleFavorite}
            />
          ))}
        </div>
      ) : (
        <div className="empty-card">
          <span className="empty-card__icon">
            <Search size={24} aria-hidden />
          </span>
          <h2>No pieces match those filters.</h2>
          <p className="empty-card__lede">Try a different search or clear the filters to see all {items.length} pieces.</p>
          <button type="button" className="btn btn--primary" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      )}
    </div>
  );
}
