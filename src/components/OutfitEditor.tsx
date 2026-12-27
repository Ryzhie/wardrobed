import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Check, Layers, Shirt, SlidersHorizontal, Sparkles, Thermometer, TriangleAlert, X } from "lucide-react";
import type {
  DayType,
  GarmentStyling,
  Item,
  LearningProfile,
  Outfit,
  OutfitSlot,
  RuleSet,
  WearRecord,
  WeatherMode,
} from "../types";
import { DAY_TYPE_SHORT, slotLabel } from "../lib/date";
import {
  buildCustomOutfit,
  dressModeFor,
  isFormalShirt,
  isFormalTrouser,
  isLayerEligible,
  isMidlayer,
  isSmartCasualBottom,
  isSmartCasualLayer,
  isSmartCasualTop,
  isSmartTop,
  isSmartTrouser,
  isTie,
  isUniformSafe,
  layerSanityError,
  orderLayers,
  outfitInner,
  outfitLayerIds,
} from "../lib/outfits";
import { itemById } from "../data/items";
import { itemContexts } from "./v2";
import { ItemImage } from "./ItemImage";
import { LookMannequin } from "./LookMannequin";
import { garmentVariantFeatures } from "./wornSprites";
import "../editor.css";

export type EditorTab = "top" | "bottom" | "layers" | "tie" | "style";
type FilterMode = "dress" | "all";

const MAX_LAYERS = 2;

/** Keep the longest sane subset of layers for the given top, ordered inner-to-outer. */
function pruneLayersForTop(
  topItem: Item | undefined,
  layerIds: string[],
  items: Item[],
  rules: RuleSet,
): string[] {
  if (!topItem) return layerIds.slice(0, MAX_LAYERS);
  const seen = new Set<string>();
  const ordered: Item[] = [];
  for (const id of layerIds) {
    if (id === topItem.id || seen.has(id)) continue;
    const item = itemById(items, id);
    if (!item || !isLayerEligible(item)) continue;
    seen.add(id);
    ordered.push(item);
  }
  const kept: Item[] = [];
  for (const layer of orderLayers(ordered)) {
    if (kept.length >= MAX_LAYERS) break;
    if (layerSanityError(topItem, [...kept, layer], rules) === null) kept.push(layer);
  }
  return kept.map((layer) => layer.id);
}

function isClean(item: Item, laundry: string[]): boolean {
  return !laundry.includes(item.id);
}

function inSlotContext(item: Item, slot: OutfitSlot, rules: RuleSet): boolean {
  if (slot === "home" || slot === "out") return itemContexts(item).includes(slot);
  if (rules.dressPack === "uniform") return rules.uniformSafeOnly ? isUniformSafe(item) : true;
  if (rules.dressPack === "smart") return itemContexts(item).includes("dress");
  return false;
}

/** Keep only non-default styling that the item actually supports; null when nothing is active. */
function normalizeStyling(styling: GarmentStyling | undefined, item: Item | undefined): GarmentStyling | null {
  if (!styling || !item) return null;
  const features = garmentVariantFeatures(item);
  const next: GarmentStyling = {};
  if (features.includes("rolled") && styling.sleeves === "rolled") next.sleeves = "rolled";
  if (features.includes("tucked") && styling.tuck === "in") next.tuck = "in";
  if (features.includes("open") && styling.zip === "open") next.zip = "open";
  return Object.keys(next).length > 0 ? next : null;
}

function initialStyling(
  initialOutfit: Outfit | null,
  items: Item[],
  laundry: string[],
): Record<string, GarmentStyling> {
  const next: Record<string, GarmentStyling> = {};
  if (!initialOutfit?.styling) return next;
  for (const [id, raw] of Object.entries(initialOutfit.styling)) {
    const item = itemById(items, id);
    if (!item || !isClean(item, laundry)) continue;
    const cleaned = normalizeStyling(raw, item);
    if (cleaned) next[id] = cleaned;
  }
  return next;
}

function activeStylingCount(styling: Record<string, GarmentStyling> | undefined): number {
  if (!styling) return 0;
  let count = 0;
  for (const entry of Object.values(styling)) {
    if (entry.sleeves === "rolled") count += 1;
    if (entry.tuck === "in") count += 1;
    if (entry.zip === "open") count += 1;
  }
  return count;
}

type Selection = {
  topId: string | null;
  bottomId: string | null;
  layerIds: string[];
  accessoryId: string | null;
};

function preferredTop(item: Item, slot: OutfitSlot, dayType: DayType, rules: RuleSet): boolean {
  if (!inSlotContext(item, slot, rules)) return false;
  if (slot !== "dress") return true;
  if (rules.dressPack === "uniform") {
    const mode = dressModeFor(dayType, rules);
    if (mode === "formal") return isFormalShirt(item);
    if (mode === "smart") return isSmartTop(item);
    return true;
  }
  if (rules.dressPack === "smart") return isSmartCasualTop(item);
  return false;
}

function preferredBottom(item: Item, slot: OutfitSlot, dayType: DayType, rules: RuleSet): boolean {
  if (!inSlotContext(item, slot, rules)) return false;
  if (slot !== "dress") return true;
  if (rules.dressPack === "uniform") {
    const mode = dressModeFor(dayType, rules);
    if (mode === "formal") return isFormalTrouser(item);
    if (mode === "smart") return isSmartTrouser(item);
    return true;
  }
  if (rules.dressPack === "smart") return isSmartCasualBottom(item);
  return false;
}

function preferredLayer(item: Item, slot: OutfitSlot, dayType: DayType, rules: RuleSet): boolean {
  if (!isLayerEligible(item)) return false;
  if (slot !== "dress") return inSlotContext(item, slot, rules);
  if (rules.dressPack === "uniform") {
    const mode = dressModeFor(dayType, rules);
    if (mode === "formal") return isUniformSafe(item) && (item.uniform ?? []).includes("formal");
    if (mode === "smart") return isUniformSafe(item) && (item.uniform ?? []).includes("smart");
    return isUniformSafe(item);
  }
  if (rules.dressPack === "smart") return isSmartCasualLayer(item);
  return false;
}

function initialSelection(
  initialOutfit: Outfit | null,
  items: Item[],
  laundry: string[],
  slot: OutfitSlot,
  dayType: DayType,
  rules: RuleSet,
): Selection {
  const cleanItem = (id: string | undefined): Item | undefined => {
    if (!id) return undefined;
    const item = itemById(items, id);
    return item && isClean(item, laundry) ? item : undefined;
  };
  const cleanItems = items.filter((item) => isClean(item, laundry));
  const tops = cleanItems.filter((item) => item.category === "top");
  const bottoms = cleanItems.filter((item) => item.category === "bottom");
  const ties = cleanItems.filter((item) => item.category === "accessory" && item.subcategory === "tie");

  let topId: string | null = null;
  let bottomId: string | null = null;
  let layerIds: string[] = [];
  let accessoryId: string | null = null;

  if (initialOutfit) {
    const top = cleanItem(initialOutfit.topId);
    if (top && top.category === "top") topId = top.id;
    const bottom = cleanItem(initialOutfit.bottomId);
    if (bottom && bottom.category === "bottom") bottomId = bottom.id;
    const seen = new Set<string>();
    for (const id of outfitLayerIds(initialOutfit)) {
      const layer = cleanItem(id);
      if (layer && isLayerEligible(layer) && !seen.has(layer.id) && layerIds.length < MAX_LAYERS) {
        seen.add(layer.id);
        layerIds.push(layer.id);
      }
    }
    if (slot === "dress") {
      const accessory = cleanItem(initialOutfit.accessoryId);
      if (accessory && accessory.category === "accessory") accessoryId = accessory.id;
    }
  }

  if (!topId) {
    const preferred = tops.find((item) => preferredTop(item, slot, dayType, rules));
    const fallback = tops.find((item) => inSlotContext(item, slot, rules));
    topId = (preferred ?? fallback ?? (slot === "dress" ? undefined : tops[0]))?.id ?? null;
  }

  if (!bottomId) {
    const preferred = bottoms.find((item) => preferredBottom(item, slot, dayType, rules));
    const fallback = bottoms.find((item) => inSlotContext(item, slot, rules));
    bottomId = (preferred ?? fallback ?? (slot === "dress" ? undefined : bottoms[0]))?.id ?? null;
  }

  if (slot === "dress" && rules.dressPack === "uniform" && dressModeFor(dayType, rules) === "formal" && !accessoryId) {
    const tie = ties.find(isTie);
    if (tie) accessoryId = tie.id;
  }
  if (slot !== "dress" || rules.dressPack !== "uniform") accessoryId = null;

  const resolvedTop = topId ? itemById(items, topId) : undefined;
  layerIds = pruneLayersForTop(resolvedTop, layerIds, items, rules);

  return { topId, bottomId, layerIds, accessoryId };
}

export function OutfitEditor({
  open,
  slot,
  dayType,
  initialOutfit,
  initialTab = "top",
  items,
  laundry,
  worn,
  weather,
  todayIso,
  learning,
  rules,
  onClose,
  onApply,
  onSavePreset,
  presetId,
  initialPresetName,
}: {
  open: boolean;
  slot: OutfitSlot;
  dayType: DayType;
  initialOutfit: Outfit | null;
  initialTab?: EditorTab;
  items: Item[];
  laundry: string[];
  worn: Record<string, WearRecord>;
  weather: WeatherMode;
  todayIso: string;
  learning?: LearningProfile;
  rules: RuleSet;
  onClose: () => void;
  onApply: (outfit: Outfit) => void;
  onSavePreset?: (name: string, outfit: Outfit, presetId?: string) => void;
  /** Set when the editor is updating an existing preset. */
  presetId?: string;
  initialPresetName?: string;
}) {
  const dressPack = rules.dressPack;
  const showTie = slot === "dress" && dressPack === "uniform";
  const [selection, setSelection] = useState<Selection>(() =>
    initialSelection(initialOutfit, items, laundry, slot, dayType, rules),
  );
  const { topId, bottomId, layerIds, accessoryId } = selection;
  const [tab, setTab] = useState<EditorTab>(initialTab);
  const [styling, setStyling] = useState<Record<string, GarmentStyling>>(() =>
    initialStyling(initialOutfit, items, laundry),
  );
  const [thermal, setThermal] = useState<boolean>(() => (initialOutfit ? outfitInner(initialOutfit) === "thermal" : false));
  const [vest, setVest] = useState<boolean>(() => (initialOutfit ? outfitInner(initialOutfit) === "vest" : false));
  const [presetName, setPresetName] = useState(initialPresetName ?? "");
  const [filter, setFilter] = useState<FilterMode>(slot === "dress" && dressPack ? "dress" : "all");
  const closeRef = useRef<HTMLButtonElement>(null);
  const initialId = initialOutfit?.id ?? "";

  useEffect(() => {
    if (!open) return;
    setSelection(initialSelection(initialOutfit, items, laundry, slot, dayType, rules));
    setTab(initialTab);
    setStyling(initialStyling(initialOutfit, items, laundry));
    setThermal(initialOutfit ? outfitInner(initialOutfit) === "thermal" : false);
    setVest(initialOutfit ? outfitInner(initialOutfit) === "vest" : false);
    setPresetName(initialPresetName ?? "");
    setFilter(slot === "dress" && dressPack ? "dress" : "all");
    // Reset only when the editor opens for a different look or slot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialId, slot, dayType, initialTab, presetId]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
  }, [open]);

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

  const orderedLayerIds = useMemo(() => {
    const selected = layerIds
      .map((id) => itemById(items, id))
      .filter((item): item is Item => Boolean(item));
    return orderLayers(selected).map((item) => item.id);
  }, [layerIds, items]);

  const result = useMemo(
    () =>
      buildCustomOutfit({
        items,
        laundry,
        slot,
        dayType,
        weather,
        topId: topId ?? undefined,
        bottomId: bottomId ?? undefined,
        layerIds: orderedLayerIds,
        accessoryId: slot === "dress" ? accessoryId ?? undefined : undefined,
        learning,
        todayIso,
        worn,
        inner: thermal ? "thermal" : vest ? "vest" : undefined,
        rules,
      }),
    [items, laundry, slot, dayType, weather, topId, bottomId, orderedLayerIds, accessoryId, learning, todayIso, worn, thermal, vest, rules],
  );

  const cleanItems = useMemo(() => items.filter((item) => isClean(item, laundry)), [items, laundry]);
  const dressOnly = slot === "dress" && filter === "dress" && dressPack !== null;
  const visible = (list: Item[]) => (dressOnly ? list.filter((item) => inSlotContext(item, slot, rules)) : list);
  const topChoices = visible(cleanItems.filter((item) => item.category === "top"));
  const bottomChoices = visible(cleanItems.filter((item) => item.category === "bottom"));
  const layerChoices = visible(cleanItems.filter(isLayerEligible));
  const tieChoices = visible(
    cleanItems.filter((item) => item.category === "accessory" && item.subcategory === "tie"),
  );

  const top = itemById(items, topId ?? undefined);
  const bottom = itemById(items, bottomId ?? undefined);
  const orderedLayers = orderedLayerIds
    .map((id) => itemById(items, id))
    .filter((item): item is Item => Boolean(item));
  const tie = showTie ? itemById(items, accessoryId ?? undefined) : undefined;

  const prunedStyling = useMemo(() => {
    const next: Record<string, GarmentStyling> = {};
    const ids = [topId, ...orderedLayerIds, ...(showTie && accessoryId ? [accessoryId] : [])];
    for (const id of ids) {
      if (!id) continue;
      const cleaned = normalizeStyling(styling[id], itemById(items, id));
      if (cleaned) next[id] = cleaned;
    }
    return Object.keys(next).length > 0 ? next : undefined;
  }, [styling, topId, orderedLayerIds, accessoryId, showTie, items]);

  const previewOutfit = result.outfit
    ? { ...result.outfit, ...(prunedStyling ? { styling: prunedStyling } : {}) }
    : null;
  const activeStyles = activeStylingCount(prunedStyling);

  const tabs: Array<{ id: EditorTab; label: string; badge?: number }> = [
    { id: "top", label: "Top" },
    { id: "bottom", label: "Bottom" },
    { id: "layers", label: "Layers" },
    ...(showTie ? [{ id: "tie" as EditorTab, label: "Tie" }] : []),
    { id: "style", label: "Style", badge: activeStyles },
  ];
  const activeTab: EditorTab = !showTie && tab === "tie" ? "top" : tab;

  const stylePieces = [
    ...(top ? [{ item: top, role: "Top" }] : []),
    ...orderedLayers.map((item, index) => ({ item, role: `Layer ${index + 1}` })),
    ...(tie ? [{ item: tie, role: "Tie" }] : []),
  ].filter((entry) => garmentVariantFeatures(entry.item).length > 0);

  const extraErrors = result.errors.filter((error) => error !== "Pick a top." && error !== "Pick a bottom.");
  const layerLimitReached = layerIds.length >= MAX_LAYERS;

  function selectTop(id: string) {
    setSelection((prev) => {
      const nextTop = itemById(items, id);
      return {
        ...prev,
        topId: id,
        layerIds: pruneLayersForTop(nextTop, prev.layerIds.filter((layerId) => layerId !== id), items, rules),
      };
    });
  }

  function selectBottom(id: string) {
    setSelection((prev) => ({
      ...prev,
      bottomId: id,
      layerIds: prev.layerIds.filter((layerId) => layerId !== id),
    }));
  }

  function toggleLayer(id: string) {
    setSelection((prev) => {
      if (prev.layerIds.includes(id)) {
        return { ...prev, layerIds: prev.layerIds.filter((layerId) => layerId !== id) };
      }
      if (prev.layerIds.length >= MAX_LAYERS) return prev;
      const topItem = itemById(items, prev.topId ?? undefined);
      if (topItem) {
        const nextLayers = orderLayers(
          [...prev.layerIds, id]
            .map((layerId) => itemById(items, layerId))
            .filter((item): item is Item => Boolean(item)),
        );
        if (layerSanityError(topItem, nextLayers, rules) !== null) return prev;
      }
      return { ...prev, layerIds: [...prev.layerIds, id] };
    });
  }

  function updateStyling(id: string, patch: GarmentStyling) {
    setStyling((prev) => ({ ...prev, [id]: { ...(prev[id] ?? {}), ...patch } }));
  }

  function handleApply() {
    if (!result.outfit || result.errors.length > 0) return;
    onApply({ ...result.outfit, ...(prunedStyling ? { styling: prunedStyling } : {}) });
    onClose();
  }

  function handleSavePreset() {
    if (!result.outfit || result.errors.length > 0 || !onSavePreset) return;
    const outfit: Outfit = { ...result.outfit, ...(prunedStyling ? { styling: prunedStyling } : {}) };
    onSavePreset(presetName.trim() || initialPresetName || `${slotLabel(slot, dressPack)} look`, outfit, presetId);
    setPresetName(presetId ? (initialPresetName ?? "") : "");
  }

  function renderItem(
    item: Item,
    selected: boolean,
    onClick: () => void,
    disabled = false,
    disabledReason?: string,
  ) {
    return (
      <button
        key={item.id}
        type="button"
        className={`editor-item ${selected ? "is-selected" : ""}`}
        aria-pressed={selected}
        onClick={onClick}
        disabled={disabled}
        title={disabled ? disabledReason : item.name}
        data-item-id={item.id}
      >
        {selected && (
          <span className="editor-item__check" aria-hidden>
            <Check size={13} />
          </span>
        )}
        <span className="editor-item__img">
          <ItemImage item={item} />
        </span>
        <span className="editor-item__name">{item.shortName}</span>
        <span className="editor-item__meta">
          <span className="swatch" style={{ background: item.colorHex }} aria-hidden />
          <span className="editor-item__color">{item.colorLabel}</span>
        </span>
        {isUniformSafe(item) && <span className="editor-item__badge">Uniform-safe</span>}
      </button>
    );
  }

  function renderSummaryRow(
    role: string,
    item: Item | undefined,
    emptyLabel: string,
    onClear: () => void,
    clearLabel: string,
  ) {
    return (
      <div className="editor-summary__row">
        <span className="editor-summary__role">{role}</span>
        {item ? (
          <>
            <span className="swatch" style={{ background: item.colorHex }} aria-hidden />
            <span className="editor-summary__name">{item.shortName}</span>
            <button
              type="button"
              className="editor-summary__remove"
              onClick={onClear}
              aria-label={clearLabel}
              title={clearLabel}
            >
              <X size={15} aria-hidden />
            </button>
          </>
        ) : (
          <span className="editor-summary__none">{emptyLabel}</span>
        )}
      </div>
    );
  }

  if (!open) return null;

  const activeChoices =
    activeTab === "top"
      ? topChoices
      : activeTab === "bottom"
        ? bottomChoices
        : activeTab === "layers"
          ? layerChoices
          : activeTab === "tie"
            ? tieChoices
            : [];

  const dressFilterLabel = dressPack === "smart" ? "Smart pieces" : "Uniform-safe";

  return (
    <div
      className="editor-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="editor-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="outfit-editor-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="editor-head">
          <div className="editor-head__copy">
            <h2 id="outfit-editor-title">Pick your own look</h2>
            <p className="editor-head__sub">
              {slotLabel(slot, dressPack)} · {slot === "dress" ? DAY_TYPE_SHORT[dayType] : slot === "home" ? "Comfort" : "Weekend"}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="editor-close"
            onClick={onClose}
            aria-label="Close outfit editor"
          >
            <X size={19} aria-hidden />
          </button>
        </header>

        <div className="editor-body">
          <section className="editor-preview" aria-label="Live preview">
            <div className="editor-preview__head">
              <span className="editor-preview__label">Live preview</span>
              {result.outfit && (
                <span className="score-pill">
                  <Sparkles size={12} aria-hidden /> {result.outfit.score}%
                </span>
              )}
            </div>

            {previewOutfit ? (
              <div className="editor-stage">
                <LookMannequin outfit={previewOutfit} items={items} size="hero" loading="eager" />
              </div>
            ) : (
              <div className="editor-placeholder" role="status">
                <span className="editor-placeholder__icon" aria-hidden>
                  <Shirt size={26} />
                </span>
                <strong>Pick a top and a bottom</strong>
                <span>Your look updates here as you choose.</span>
              </div>
            )}

            {extraErrors.length > 0 && (
              <ul className="editor-notes editor-notes--error" role="alert">
                {extraErrors.map((error) => (
                  <li key={error}>
                    <TriangleAlert size={14} aria-hidden /> <span>{error}</span>
                  </li>
                ))}
              </ul>
            )}

            {result.outfit && result.warnings.length > 0 && (
              <ul className="editor-notes editor-notes--warn">
                {result.warnings.map((warning) => (
                  <li key={warning}>
                    <TriangleAlert size={14} aria-hidden /> <span>{warning}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="editor-summary" aria-label="Selected pieces">
              {renderSummaryRow("Top", top, "Pick a top", () => setSelection((prev) => ({ ...prev, topId: null })), "Clear top")}
              {renderSummaryRow("Bottom", bottom, "Pick a bottom", () => setSelection((prev) => ({ ...prev, bottomId: null })), "Clear bottom")}
              <div className="editor-summary__layers">
                <div className="editor-summary__layers-head">
                  <span className="editor-summary__role">Layers</span>
                  <span className="editor-summary__order">inner → outer</span>
                </div>
                {orderedLayers.length === 0 ? (
                  <span className="editor-summary__none">None</span>
                ) : (
                  orderedLayers.map((layer, index) => (
                    <div key={layer.id} className="editor-summary__row editor-summary__row--layer">
                      <span className="editor-summary__role">Layer {index + 1}</span>
                      <span className="swatch" style={{ background: layer.colorHex }} aria-hidden />
                      <span className="editor-summary__name">{layer.shortName}</span>
                      <button
                        type="button"
                        className="editor-summary__remove"
                        onClick={() => toggleLayer(layer.id)}
                        aria-label={`Remove ${layer.shortName}`}
                        title={`Remove ${layer.shortName}`}
                      >
                        <X size={15} aria-hidden />
                      </button>
                    </div>
                  ))
                )}
              </div>
              {showTie &&
                renderSummaryRow("Tie", tie, "No tie", () => setSelection((prev) => ({ ...prev, accessoryId: null })), "Clear tie")}
              {thermal && (
                <div className="editor-summary__row editor-summary__row--thermal">
                  <span className="editor-summary__role">Thermal</span>
                  <span className="editor-summary__name">Base layer on</span>
                  <button
                    type="button"
                    className="editor-summary__remove"
                    onClick={() => setThermal(false)}
                    aria-label="Turn off thermal"
                    title="Turn off thermal"
                  >
                    <X size={15} aria-hidden />
                  </button>
                </div>
              )}
              {vest && (
                <div className="editor-summary__row editor-summary__row--thermal editor-summary__row--vest">
                  <span className="editor-summary__role">Vest</span>
                  <span className="editor-summary__name">Inner layer on</span>
                  <button
                    type="button"
                    className="editor-summary__remove"
                    onClick={() => setVest(false)}
                    aria-label="Turn off vest"
                    title="Turn off vest"
                  >
                    <X size={15} aria-hidden />
                  </button>
                </div>
              )}
            </div>
            {onSavePreset && (
              <div className="editor-preset">
                <label className="editor-preset__label" htmlFor="editor-preset-name">
                  {presetId ? "Update this preset" : "Save as preset"}
                </label>
                <div className="editor-preset__row">
                  <input
                    id="editor-preset-name"
                    type="text"
                    className="editor-preset__input"
                    value={presetName}
                    onChange={(event) => setPresetName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleSavePreset();
                      }
                    }}
                    placeholder={initialPresetName ? initialPresetName : "Name it, e.g. Weekend casual"}
                    maxLength={48}
                    data-preset-name
                  />
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    disabled={result.errors.length > 0}
                    onClick={handleSavePreset}
                    data-save-preset
                  >
                    <Bookmark size={14} aria-hidden /> {presetId ? "Update preset" : "Save preset"}
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="editor-picker" aria-label="Choose pieces">
            <div className="editor-tabs" role="tablist" aria-label="Piece type">
              {tabs.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  id={`editor-tab-${entry.id}`}
                  aria-selected={activeTab === entry.id}
                  aria-controls="editor-panel"
                  className={`editor-tab ${activeTab === entry.id ? "is-active" : ""}`}
                  onClick={() => setTab(entry.id)}
                >
                  {entry.label}
                  {entry.badge ? <span className="editor-tab__badge">{entry.badge}</span> : null}
                </button>
              ))}
            </div>

            {slot === "dress" && dressPack !== null && activeTab !== "style" && (
              <div className="editor-filter" role="group" aria-label="Filter pieces">
                <button
                  type="button"
                  className={`editor-filter__btn ${filter === "dress" ? "is-active" : ""}`}
                  aria-pressed={filter === "dress"}
                  onClick={() => setFilter("dress")}
                >
                  {dressFilterLabel}
                </button>
                <button
                  type="button"
                  className={`editor-filter__btn ${filter === "all" ? "is-active" : ""}`}
                  aria-pressed={filter === "all"}
                  onClick={() => setFilter("all")}
                >
                  All clean
                </button>
              </div>
            )}

            <div
              className="editor-panel"
              role="tabpanel"
              id="editor-panel"
              aria-labelledby={`editor-tab-${activeTab}`}
            >
              {activeTab === "layers" && (
                <p className="editor-hint">
                  <Layers size={14} aria-hidden /> Light tops: up to 2 layers (midlayer + outer). Sweatshirts/jumpers: one outer layer max.
                </p>
              )}
              {activeTab === "tie" && (
                <p className="editor-hint">
                  {rules.tiesOnFormalDays
                    ? "Formal days expect a tie; smart-casual days allow a plain tie with a plain shirt and no layer."
                    : "Ties are optional on formal days; smart-casual days allow a plain tie with a plain shirt and no layer."}
                </p>
              )}

              {activeTab === "style" ? (
                <div className="style-list">
                  <button
                    type="button"
                    className={`thermal-toggle ${thermal ? "is-active" : ""}`}
                    aria-pressed={thermal}
                    onClick={() =>
                      setThermal((value) => {
                        const next = !value;
                        if (next) setVest(false);
                        return next;
                      })
                    }
                    data-thermal-toggle
                  >
                    <span className="thermal-toggle__icon" aria-hidden>
                      <Thermometer size={17} />
                    </span>
                    <span className="thermal-toggle__text">
                      <span className="thermal-toggle__title">Thermal base layer</span>
                      <span className="thermal-toggle__sub">Warmth without extra visible layers.</span>
                    </span>
                    <span className="thermal-toggle__state">{thermal ? "On" : "Off"}</span>
                  </button>
                  <button
                    type="button"
                    className={`vest-toggle ${vest ? "is-active" : ""}`}
                    aria-pressed={vest}
                    onClick={() =>
                      setVest((value) => {
                        const next = !value;
                        if (next) setThermal(false);
                        return next;
                      })
                    }
                    data-vest-toggle
                  >
                    <span className="thermal-toggle__icon" aria-hidden>
                      <Layers size={17} />
                    </span>
                    <span className="thermal-toggle__text">
                      <span className="thermal-toggle__title">Vest inner layer</span>
                      <span className="thermal-toggle__sub">Warmth without extra visible layers.</span>
                    </span>
                    <span className="thermal-toggle__state">{vest ? "On" : "Off"}</span>
                  </button>
                  {stylePieces.length === 0 ? (
                    <p className="style-empty">
                      <SlidersHorizontal size={15} aria-hidden /> Pick a shirt, top or jacket to style it.
                    </p>
                  ) : (
                    stylePieces.map(({ item, role }) => {
                      const features = garmentVariantFeatures(item);
                      const current = styling[item.id] ?? {};
                      const sleeves = current.sleeves ?? "down";
                      const tuck = current.tuck ?? "out";
                      const zip = current.zip ?? "closed";
                      return (
                        <div key={item.id} className="style-row" data-item-id={item.id}>
                          <div className="style-row__head">
                            <span className="style-row__thumb">
                              <ItemImage item={item} />
                            </span>
                            <span className="style-row__text">
                              <span className="style-row__role">{role}</span>
                              <span className="style-row__name">{item.shortName}</span>
                            </span>
                          </div>
                          <div className="style-row__groups">
                            {features.includes("rolled") && (
                              <div className="style-toggle" role="group" aria-label={`Sleeves for ${item.shortName}`}>
                                <button
                                  type="button"
                                  className={`style-toggle__btn ${sleeves === "down" ? "is-active" : ""}`}
                                  aria-pressed={sleeves === "down"}
                                  onClick={() => updateStyling(item.id, { sleeves: "down" })}
                                >
                                  Sleeves down
                                </button>
                                <button
                                  type="button"
                                  className={`style-toggle__btn ${sleeves === "rolled" ? "is-active" : ""}`}
                                  aria-pressed={sleeves === "rolled"}
                                  onClick={() => updateStyling(item.id, { sleeves: "rolled" })}
                                >
                                  Sleeves rolled up
                                </button>
                              </div>
                            )}
                            {features.includes("tucked") && (
                              <div className="style-toggle" role="group" aria-label={`Tuck for ${item.shortName}`}>
                                <button
                                  type="button"
                                  className={`style-toggle__btn ${tuck === "out" ? "is-active" : ""}`}
                                  aria-pressed={tuck === "out"}
                                  onClick={() => updateStyling(item.id, { tuck: "out" })}
                                >
                                  Untucked
                                </button>
                                <button
                                  type="button"
                                  className={`style-toggle__btn ${tuck === "in" ? "is-active" : ""}`}
                                  aria-pressed={tuck === "in"}
                                  onClick={() => updateStyling(item.id, { tuck: "in" })}
                                >
                                  Tucked in
                                </button>
                              </div>
                            )}
                            {features.includes("open") && (
                              <div className="style-toggle" role="group" aria-label={`Front for ${item.shortName}`}>
                                <button
                                  type="button"
                                  className={`style-toggle__btn ${zip === "closed" ? "is-active" : ""}`}
                                  aria-pressed={zip === "closed"}
                                  onClick={() => updateStyling(item.id, { zip: "closed" })}
                                >
                                  {item.subcategory === "jacket" ? "Closed" : "Zip up"}
                                </button>
                                <button
                                  type="button"
                                  className={`style-toggle__btn ${zip === "open" ? "is-active" : ""}`}
                                  aria-pressed={zip === "open"}
                                  onClick={() => updateStyling(item.id, { zip: "open" })}
                                >
                                  {item.subcategory === "jacket" ? "Open front" : "Zip open"}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="editor-grid">
                  {activeTab === "top" &&
                    topChoices.map((item) =>
                      renderItem(item, topId === item.id, () => selectTop(item.id)),
                    )}
                  {activeTab === "bottom" &&
                    bottomChoices.map((item) =>
                      renderItem(item, bottomId === item.id, () => selectBottom(item.id)),
                    )}
                  {activeTab === "layers" &&
                    layerChoices.map((item) => {
                      const selected = layerIds.includes(item.id);
                      const usedAsTop = item.id === topId;
                      const usedAsBottom = item.id === bottomId;
                      let disabled = false;
                      let reason: string | undefined;
                      if (selected) {
                        disabled = false;
                      } else if (usedAsTop) {
                        disabled = true;
                        reason = "Already picked as the top";
                      } else if (usedAsBottom) {
                        disabled = true;
                        reason = "Already picked as the bottom";
                      } else if (layerLimitReached) {
                        disabled = true;
                        reason = "Remove a layer first — up to 2";
                      } else if (top) {
                        const candidate = orderLayers([...orderedLayers, item]);
                        const sanity = layerSanityError(top, candidate, rules);
                        if (sanity) {
                          disabled = true;
                          reason = sanity.startsWith("Too warm/thick")
                            ? "Too warm/thick with this top — try a thermal or fewer layers."
                            : sanity;
                        }
                      }
                      return renderItem(item, selected, () => toggleLayer(item.id), disabled, reason);
                    })}
                  {activeTab === "tie" && (
                    <>
                      <button
                        type="button"
                        className={`editor-item editor-item--none ${accessoryId === null ? "is-selected" : ""}`}
                        aria-pressed={accessoryId === null}
                        onClick={() => setSelection((prev) => ({ ...prev, accessoryId: null }))}
                        data-item-id="no-tie"
                      >
                        {accessoryId === null && (
                          <span className="editor-item__check" aria-hidden>
                            <Check size={13} />
                          </span>
                        )}
                        <span className="editor-item__none-icon" aria-hidden>
                          <X size={22} />
                        </span>
                        <span className="editor-item__name">No tie</span>
                      </button>
                      {tieChoices.map((item) =>
                        renderItem(item, accessoryId === item.id, () =>
                          setSelection((prev) => ({ ...prev, accessoryId: item.id })),
                        ),
                      )}
                    </>
                  )}
                </div>
              )}

              {activeTab !== "style" && activeChoices.length === 0 && activeTab !== "tie" && (
                <p className="editor-empty">No clean pieces in this tab yet.</p>
              )}
              {activeTab === "tie" && tieChoices.length === 0 && (
                <p className="editor-empty">No clean ties right now — you can still go without one.</p>
              )}
            </div>
          </section>
        </div>

        <footer className="editor-foot">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={result.errors.length > 0}
            onClick={handleApply}
          >
            <Check size={16} aria-hidden /> Use this look
          </button>
        </footer>
      </div>
    </div>
  );
}
