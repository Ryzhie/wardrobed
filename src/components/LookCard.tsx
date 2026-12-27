import { useEffect, useState } from "react";
import {
  ArrowRight,
  Bookmark,
  BookmarkPlus,
  Check,
  CircleAlert,
  LayoutGrid,
  Layers,
  Pencil,
  RefreshCw,
  Share2,
  Shirt,
  ShoppingBasket,
  SlidersHorizontal,
  Sparkles,
  Thermometer,
  TriangleAlert,
} from "lucide-react";
import type { AiSettings, DayInfo, DayType, Item, Outfit, OutfitSlot, WeatherMode } from "../types";
import { DAY_TYPE_SHORT, slotLabel } from "../lib/date";
import { outfitInner, outfitItems, outfitLayerIds, outfitSummary, outfitTitle } from "../lib/outfits";
import { buildSharedLook, type SharedLook } from "../lib/share";
import { aiCaption } from "../lib/ai";
import { hasAiKey } from "../lib/settings";
import { itemLabel } from "../data/items";
import { asV2 } from "./v2";
import { OutfitCollage } from "./OutfitCollage";
import { LookMannequin } from "./LookMannequin";
import { ShareLookModal } from "./ShareLookModal";
import { garmentVariantFeatures } from "./wornSprites";

function slotTone(slot: OutfitSlot, dayType: DayType): string {
  if (slot === "home") return "home";
  if (slot === "out") return "weekend";
  return dayType === "formal" ? "formal" : "smart";
}

function pieceRole(item: Item, layerIds: string[]): string {
  if (layerIds.includes(item.id)) return "Layer";
  if (item.category === "accessory") return "Tie";
  if (item.category === "top") return "Top";
  return "Bottom";
}

export function LookCard({
  outfit,
  slot,
  dayType,
  items,
  weather,
  selectedDay,
  loggedToday,
  emptyReasons,
  onWear,
  onShuffle,
  onPlan,
  onSendToLaundry,
  onOpenItem,
  onOpenLaundry,
  onGoToWardrobe,
  onEdit,
  onStyle,
  onSavePreset,
  dressPack = "uniform",
  aiSettings,
  toast,
}: {
  outfit: Outfit | null;
  slot: OutfitSlot;
  dayType: DayType;
  items: Item[];
  weather: WeatherMode;
  selectedDay: DayInfo;
  loggedToday: boolean;
  emptyReasons: string[];
  onWear: (outfit: Outfit) => void;
  onShuffle: () => void;
  onPlan: (outfit: Outfit) => void;
  onSendToLaundry: (outfit: Outfit) => void;
  onOpenItem: (item: Item) => void;
  onOpenLaundry: () => void;
  onGoToWardrobe: () => void;
  onEdit: () => void;
  onStyle?: () => void;
  onSavePreset?: () => void;
  dressPack?: "uniform" | "smart" | null;
  aiSettings?: AiSettings;
  toast?: (message: string) => void;
}) {
  const label = slotLabel(slot, dressPack);
  const tone = slotTone(slot, dayType);
  const [view, setView] = useState<"mannequin" | "flat">("mannequin");
  const [layerOn, setLayerOn] = useState(true);
  const [caption, setCaption] = useState<string | null>(null);
  const [captionBusy, setCaptionBusy] = useState(false);
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [shareLook, setShareLook] = useState<SharedLook | null>(null);
  const outfitId = outfit?.id ?? "";

  useEffect(() => {
    setLayerOn(true);
    setCaption(null);
    setCaptionError(null);
    setCaptionBusy(false);
    setShareLook(null);
  }, [outfitId]);

  function openShare() {
    if (!outfit) return;
    setShareLook(buildSharedLook(outfit, items, { dressPack }));
  }

  async function handleCaption() {
    if (!outfit) return;
    if (!aiSettings || !hasAiKey(aiSettings)) {
      toast?.("AI captions are optional — add a BYOK API key in Settings → AI first.");
      return;
    }
    setCaptionBusy(true);
    setCaptionError(null);
    try {
      const text = await aiCaption(aiSettings, outfitSummary(outfit, items));
      setCaption(text);
    } catch (error) {
      setCaptionError(error instanceof Error ? error.message : "Could not generate a caption.");
    } finally {
      setCaptionBusy(false);
    }
  }

  if (!outfit) {
    return (
      <article className={`look-card look-card--${slot}`}>
        <header className="look-card__head">
          <div className="look-card__head-left">
            <span className="look-card__plate">Look {slot === "home" ? "01" : "02"}</span>
            <span className={`badge badge--${tone}`}>{label}</span>
            <span className="look-card__sub">
              {slot === "dress" ? DAY_TYPE_SHORT[dayType] : slot === "home" ? "Comfort" : "Weekend"}
            </span>
          </div>
        </header>
        <div className="look-card__empty">
          <span className="look-card__empty-icon">
            <CircleAlert size={24} aria-hidden />
          </span>
          <h2>No clean {label.toLowerCase()} look yet.</h2>
          <p className="look-card__empty-lede">
            {slot === "home"
              ? "Home picks only use your home pool."
              : slot === "out"
                ? "Out picks only use your out pool."
                : dressPack === "smart"
                  ? "Smart-casual picks only use your smart pieces."
                  : "Dress-code picks only use your uniform-safe pieces."}
          </p>
          <ul className="empty-reasons">
            {emptyReasons.map((reason) => (
              <li key={reason}>
                <TriangleAlert size={14} aria-hidden /> {reason}
              </li>
            ))}
          </ul>
          <div className="empty-card__actions">
            <button type="button" className="btn btn--primary" onClick={onOpenLaundry}>
              <ShoppingBasket size={16} aria-hidden /> Open laundry
            </button>
            <button type="button" className="btn btn--secondary" onClick={onEdit}>
              <Pencil size={15} aria-hidden /> Pick your own
            </button>
            <button type="button" className="btn btn--secondary" onClick={onGoToWardrobe}>
              View wardrobe
            </button>
          </div>
        </div>
      </article>
    );
  }

  const pieces = outfitItems(outfit, items);
  const paletteItems = pieces.filter(
    (item, index, arr) => arr.findIndex((x) => x.color === item.color) === index,
  );
  const reasons = outfit.reasons.slice(0, 3);
  const checks = outfit.checks ?? [];
  const checkTotal = checks.reduce((sum, check) => sum + check.score, 0);
  const layerIds = outfitLayerIds(outfit);
  const hasLayer = layerIds.some((id) => items.some((item) => item.id === id));
  const styleable = pieces.some((item) => garmentVariantFeatures(item).length > 0);
  const stylingChips: Array<{ key: string; label: string; title: string }> = [];
  for (const item of pieces) {
    const styling = outfit.styling?.[item.id];
    if (!styling) continue;
    if (styling.sleeves === "rolled") {
      stylingChips.push({
        key: `${item.id}-sleeves`,
        label: "Sleeves rolled",
        title: `${item.shortName}: sleeves rolled up`,
      });
    }
    if (styling.tuck === "in") {
      stylingChips.push({
        key: `${item.id}-tuck`,
        label: "Tucked in",
        title: `${item.shortName}: tucked in`,
      });
    }
    if (styling.zip === "open") {
      const label = item.subcategory === "jacket" ? "Open front" : "Zip open";
      stylingChips.push({
        key: `${item.id}-zip`,
        label,
        title: `${item.shortName}: ${label.toLowerCase()}`,
      });
    }
  }

  return (
    <article className={`look-card look-card--${slot}`}>
      <header className="look-card__head">
        <div className="look-card__head-left">
          <span className="look-card__plate">Look {slot === "home" ? "01" : "02"}</span>
          <span className={`badge badge--${tone}`}>{label}</span>
          <span className="look-card__sub">
            {slot === "dress" ? DAY_TYPE_SHORT[dayType] : slot === "home" ? "Comfort" : "Weekend"}
          </span>
        </div>
        <div className="look-card__head-right">
          {loggedToday && (
            <span className="badge badge--logged">
              <Check size={12} aria-hidden /> Logged today
            </span>
          )}
          <span className="score-pill">
            <Sparkles size={12} aria-hidden /> {outfit.score}%
          </span>
        </div>
      </header>

      <div className="look-card__stage">
        {view === "mannequin" ? (
          <LookMannequin
            outfit={outfit}
            items={items}
            size="hero"
            showLayer={layerOn}
            loading="eager"
            onOpenItem={onOpenItem}
          />
        ) : (
          <OutfitCollage outfit={outfit} items={items} onItemClick={onOpenItem} />
        )}
      </div>

      <div className="look-card__controls">
        <div className="seg-toggle" role="group" aria-label="Look view">
          <button
            type="button"
            className={`seg-toggle__btn ${view === "mannequin" ? "is-active" : ""}`}
            aria-pressed={view === "mannequin"}
            onClick={() => setView("mannequin")}
          >
            <Shirt size={14} aria-hidden /> On the mannequin
          </button>
          <button
            type="button"
            className={`seg-toggle__btn ${view === "flat" ? "is-active" : ""}`}
            aria-pressed={view === "flat"}
            onClick={() => setView("flat")}
          >
            <LayoutGrid size={14} aria-hidden /> Flat lay
          </button>
        </div>
        {hasLayer && view === "mannequin" && (
          <div className="seg-toggle seg-toggle--layer" role="group" aria-label="Layer preview">
            <button
              type="button"
              className={`seg-toggle__btn ${layerOn ? "is-active" : ""}`}
              aria-pressed={layerOn}
              onClick={() => setLayerOn(true)}
            >
              <Layers size={14} aria-hidden /> Layer on
            </button>
            <button
              type="button"
              className={`seg-toggle__btn ${!layerOn ? "is-active" : ""}`}
              aria-pressed={!layerOn}
              onClick={() => setLayerOn(false)}
            >
              Layer off
            </button>
          </div>
        )}
      </div>

      <div className="look-card__body">
        <h2 className="look-card__title">{outfitTitle(outfit, items)}</h2>
        <div className="hero-pieces">
          {pieces.map((item) => (
            <button key={item.id} type="button" className="hero-piece" data-item-id={item.id} onClick={() => onOpenItem(item)}>
              <span className="swatch" style={{ background: item.colorHex }} aria-hidden />
              <span className="hero-piece__text">
                <span className="hero-piece__role">{pieceRole(item, layerIds)}</span>
                <span className="hero-piece__name">{itemLabel(item)}</span>
              </span>
              {asV2(item).neglected && <span className="badge badge--neglected">Neglected</span>}
              <ArrowRight size={14} aria-hidden />
            </button>
          ))}
        </div>

        {outfitInner(outfit) && (
          <div className="look-card__thermal">
            <span
              className="style-chip style-chip--thermal"
              title={outfitInner(outfit) === "vest" ? "Vest inner layer worn under the top" : "Thermal base layer worn under the top"}
            >
              <Thermometer size={13} aria-hidden /> {outfitInner(outfit) === "vest" ? "Vest" : "Thermal"}
            </span>
          </div>
        )}

        {stylingChips.length > 0 && (
          <div className="look-card__styling" role="group" aria-label="Styling">
            <SlidersHorizontal size={13} aria-hidden />
            <span className="look-card__styling-label">Styled</span>
            {stylingChips.map((chip) => (
              <span key={chip.key} className="style-chip" title={chip.title}>
                {chip.label}
              </span>
            ))}
          </div>
        )}

        <details className="why-block">
          <summary>
            <Sparkles size={15} aria-hidden /> Why this works
            {checks.length > 0 && (
              <span className="why-block__total" aria-label={`Scorecard ${checkTotal} out of ${checks.length * 5}`}>
                {checkTotal}/{checks.length * 5}
              </span>
            )}
          </summary>
          {checks.length > 0 && (
            <div className="check-card" role="group" aria-label="Outfit scorecard">
              <div className="check-card__head">
                <span className="check-card__title">Scorecard</span>
                <span className="check-card__total">
                  {checkTotal}/{checks.length * 5}
                  {checks.every((check) => check.score >= 4) && (
                    <span className="check-card__pass" title="Every check 4 or above">
                      <Check size={12} aria-hidden /> Pass
                    </span>
                  )}
                  <button
                    type="button"
                    className="check-card__share"
                    onClick={openShare}
                    aria-label="Share this scorecard"
                    title="Share this scorecard"
                  >
                    <Share2 size={13} aria-hidden /> <span>Share</span>
                  </button>
                </span>
              </div>
              <ul className="check-card__rows">
                {checks.map((check, index) => (
                  <li key={check.key} className="check-card__row">
                    <span className="check-card__num" aria-hidden>
                      {index + 1}
                    </span>
                    <span className="check-card__label">{check.label}</span>
                    <span className="check-card__dots" aria-hidden>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <span key={n} className={`check-card__dot ${n <= check.score ? "is-on" : ""}`} />
                      ))}
                    </span>
                    <span className="check-card__score">{check.score}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ul className="why-list">
            {reasons.map((reason) => (
              <li key={reason}>
                <Check size={14} aria-hidden />
                <span>{reason}</span>
              </li>
            ))}
          </ul>
          <div className="ai-caption">
            <div className="ai-caption__row">
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => void handleCaption()}
                disabled={captionBusy}
              >
                <Sparkles size={14} aria-hidden />{" "}
                {captionBusy ? "Writing…" : caption ? "Regenerate AI note" : "AI stylist note"}
              </button>
              <span className="ai-caption__hint">
                {aiSettings && hasAiKey(aiSettings)
                  ? `Optional · ${aiSettings.model || aiSettings.provider}`
                  : "Optional · add a BYOK key in Settings → AI"}
              </span>
            </div>
            {caption && <p className="ai-caption__text">{caption}</p>}
            {captionError && <p className="ai-caption__error">{captionError}</p>}
          </div>
        </details>

        <div className="palette-row" aria-label="Outfit palette">
          {paletteItems.map((item) => (
            <span key={item.color} className="palette-chip">
              <span className="swatch" style={{ background: item.colorHex }} aria-hidden />
              {item.colorLabel}
            </span>
          ))}
        </div>

        <div className="look-card__actions">
          <button type="button" className="btn btn--primary" onClick={() => onWear(outfit)}>
            <Check size={16} aria-hidden />
            {selectedDay.isToday ? "Wear today" : `Wear on ${selectedDay.short}`}
          </button>
          <button type="button" className="btn btn--secondary" onClick={onShuffle}>
            <RefreshCw size={15} aria-hidden /> Shuffle
          </button>
          <button type="button" className="btn btn--secondary" onClick={() => onPlan(outfit)}>
            <Bookmark size={15} aria-hidden /> Save to week
          </button>
          <button type="button" className="btn btn--secondary" onClick={openShare}>
            <Share2 size={15} aria-hidden /> Share
          </button>
          <button type="button" className="btn btn--secondary" onClick={onEdit}>
            <Pencil size={15} aria-hidden /> Edit look
          </button>
          {styleable && onStyle && (
            <button type="button" className="btn btn--secondary" onClick={onStyle}>
              <SlidersHorizontal size={15} aria-hidden /> Style
            </button>
          )}
          {onSavePreset && (
            <button
              type="button"
              className="btn btn--secondary"
              onClick={onSavePreset}
              title="Save this look as a preset"
            >
              <BookmarkPlus size={15} aria-hidden /> Preset
            </button>
          )}
          <button
            type="button"
            className="btn btn--icon"
            onClick={() => onSendToLaundry(outfit)}
            title="Send this look to laundry"
            aria-label="Send this look to laundry"
          >
            <ShoppingBasket size={16} aria-hidden />
          </button>
        </div>
      </div>
      <ShareLookModal
        open={shareLook !== null}
        look={shareLook}
        items={items}
        onClose={() => setShareLook(null)}
        toast={toast}
      />
    </article>
  );
}
