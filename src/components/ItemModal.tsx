import { useEffect } from "react";
import {
  Check,
  CircleAlert,
  Heart,
  ShoppingBasket,
  Thermometer,
  Trash2,
  X,
} from "lucide-react";
import type { Item, WearRecord } from "../types";
import {
  CATEGORY_LABELS,
  FABRIC_LABELS,
  FIT_LABELS,
  FORMALITY_LABELS,
  NECKLINE_LABELS,
  PATTERN_LABELS,
  STYLE_LABELS,
  UNIFORM_LABELS,
  SUBCATEGORY_LABELS,
} from "../data/items";
import { formatDateLabel } from "../lib/date";
import { itemBadge } from "./ItemCard";
import {
  CONDITION_LABELS,
  ConditionChip,
  CONTEXT_LABELS,
  FlagBadges,
  QtyBadge,
  asV2,
  itemCondition,
  itemContexts,
  itemQty,
  itemUseType,
  useTypeLabel,
} from "./v2";
import { ItemImage } from "./ItemImage";

export function ItemModal({
  item,
  inLaundry,
  favorite,
  wear,
  comboCount,
  todayIso,
  onClose,
  onToggleLaundry,
  onToggleFavorite,
  onLogWear,
  onDeleteCustom,
}: {
  item: Item;
  inLaundry: boolean;
  favorite: boolean;
  wear: WearRecord | undefined;
  comboCount: number;
  todayIso: string;
  onClose: () => void;
  onToggleLaundry: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onLogWear: (id: string) => void;
  onDeleteCustom: (id: string) => void;
}) {
  useEffect(() => {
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
  }, [onClose]);

  const badge = itemBadge(item);
  const count = wear?.count ?? 0;
  const lastWorn = wear?.lastWorn ?? null;
  const wornToday = lastWorn === todayIso;
  const flagNotes: string[] = [];
  if (asV2(item).neglected) {
    flagNotes.push("Neglected piece — it only appears when it genuinely fits the look, not forced into picks.");
  }
  if (asV2(item).review) {
    flagNotes.push("Marked for review — a possible removal; re-check before keeping.");
  }
  if (asV2(item).photoPending) {
    flagNotes.push("Photo pending — showing a colour tile until a photo lands.");
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="modal item-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button type="button" className="modal__close" onClick={onClose} aria-label="Close item details">
          <X size={19} aria-hidden />
        </button>

        <div className="item-modal__visual">
          <div className="item-modal__image-wrap">
            <ItemImage item={item} className="item-modal__img" showPlaceholderLabel />
          </div>
          <div className="item-modal__badges">
            <span className={`badge badge--${badge.tone}`}>{badge.label}</span>
            <QtyBadge item={item} />
            <ConditionChip item={item} />
            {item.custom && <span className="badge badge--weekend">Added by you</span>}
            <FlagBadges item={item} />
          </div>
        </div>

        <div className="item-modal__content">
          <p className="item-modal__meta-line">
            {CATEGORY_LABELS[item.category]} · {SUBCATEGORY_LABELS[item.subcategory]}
            {!item.custom ? ` · #${item.id}` : ""}
          </p>
          <h2 id="item-modal-title">{item.name}</h2>
          <p className="item-modal__note">{item.note}</p>

          <div className="item-modal__meta-grid">
            <div className="meta-cell">
              <span className="meta-cell__label">Colour</span>
              <span className="meta-cell__value">
                <span className="swatch" style={{ background: item.colorHex }} aria-hidden />
                {item.colorLabel}
              </span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Formality</span>
              <span className="meta-cell__value">{FORMALITY_LABELS[item.formality]}</span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Pattern</span>
              <span className="meta-cell__value">{PATTERN_LABELS[item.pattern]}</span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Fit</span>
              <span className="meta-cell__value">{FIT_LABELS[item.fit]}</span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Fabric</span>
              <span className="meta-cell__value">{FABRIC_LABELS[item.fabric]}</span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Style</span>
              <span className="meta-cell__value">{item.style.map((tag) => STYLE_LABELS[tag]).join(" · ")}</span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Neckline</span>
              <span className="meta-cell__value">{NECKLINE_LABELS[item.neckline]}</span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Warmth</span>
              <span className="meta-cell__value meta-cell__value--warmth">
                <Thermometer size={14} aria-hidden />
                <span className="warmth-dots" aria-label={`Warmth ${item.warmth} out of 5`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <span key={n} className={n <= item.warmth ? "is-on" : ""} />
                  ))}
                </span>
              </span>
            </div>
            <div className="meta-cell meta-cell--wide">
              <span className="meta-cell__label">Uniform pack</span>
              <span className="meta-cell__value">
                {(item.uniform?.length ?? 0) > 0
                  ? item.uniform.map((code) => UNIFORM_LABELS[code]).join(" · ")
                  : "Not uniform-safe — casual and smart-casual pools only"}
              </span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Quantity</span>
              <span className="meta-cell__value">
                {itemQty(item)} piece{itemQty(item) === 1 ? "" : "s"}
                {itemQty(item) > 1 ? " — identical spares" : ""}
              </span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Use type</span>
              <span className="meta-cell__value">{useTypeLabel(itemUseType(item))}</span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Condition</span>
              <span className="meta-cell__value">
                {itemCondition(item) ? CONDITION_LABELS[itemCondition(item)!] : "Not recorded"}
              </span>
            </div>
            <div className="meta-cell">
              <span className="meta-cell__label">Contexts</span>
              <span className="meta-cell__value meta-cell__value--contexts">
                {itemContexts(item).map((context) => (
                  <span key={context} className={`context-chip context-chip--${context}`}>
                    {CONTEXT_LABELS[context]}
                  </span>
                ))}
              </span>
            </div>
          </div>

          {flagNotes.length > 0 && (
            <ul className="item-modal__flags">
              {flagNotes.map((note) => (
                <li key={note}>
                  <CircleAlert size={14} aria-hidden />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="item-modal__stats">
            <div>
              <span className="meta-cell__label">Wears logged</span>
              <strong>{count}</strong>
            </div>
            <div>
              <span className="meta-cell__label">Last worn</span>
              <strong>{lastWorn ? formatDateLabel(lastWorn) : "Never"}</strong>
            </div>
            <div>
              <span className="meta-cell__label">Clean looks</span>
              <strong>{comboCount}</strong>
            </div>
          </div>

          <div className="item-modal__actions">
            <button
              type="button"
              className={`btn ${inLaundry ? "btn--primary" : "btn--secondary"}`}
              onClick={() => onToggleLaundry(item.id)}
            >
              {inLaundry ? <Check size={16} aria-hidden /> : <ShoppingBasket size={16} aria-hidden />}
              {inLaundry ? "Mark clean" : "Add to laundry"}
            </button>
            <button type="button" className="btn btn--secondary" onClick={() => onLogWear(item.id)}>
              <Check size={16} aria-hidden /> {wornToday ? "Log another wear" : "Log a wear"}
            </button>
            <button
              type="button"
              className={`btn btn--icon ${favorite ? "is-favourite" : ""}`}
              onClick={() => onToggleFavorite(item.id)}
              aria-label={favorite ? "Remove from favourites" : "Add to favourites"}
              aria-pressed={favorite}
              title={favorite ? "Remove from favourites" : "Add to favourites"}
            >
              <Heart size={17} fill={favorite ? "currentColor" : "none"} aria-hidden />
            </button>
            {item.custom && (
              <button
                type="button"
                className="btn btn--icon btn--danger"
                onClick={() => onDeleteCustom(item.id)}
                aria-label={`Remove ${item.name} from wardrobe`}
                title="Remove custom item"
              >
                <Trash2 size={17} aria-hidden />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
