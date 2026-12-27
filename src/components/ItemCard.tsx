import { Heart, ShoppingBasket } from "lucide-react";
import type { Item } from "../types";
import { SUBCATEGORY_LABELS } from "../data/items";
import { ConditionChip, FlagBadges, QtyBadge, itemUseType, useTypeLabel } from "./v2";
import { ItemImage } from "./ItemImage";

export function itemBadge(item: Item): { label: string; tone: "formal" | "smart" | "weekend" } {
  const uniform = item.uniform ?? [];
  if (uniform.includes("formal") && uniform.includes("smart")) {
    return { label: "Formal + smart", tone: "formal" };
  }
  if (uniform.includes("formal")) return { label: "Formal", tone: "formal" };
  if (uniform.includes("smart")) return { label: "Smart casual", tone: "smart" };
  if (item.formality === "formal") return { label: "Formal", tone: "formal" };
  if (item.formality === "smart") return { label: "Smart casual", tone: "smart" };
  return { label: "Casual", tone: "weekend" };
}

export function ItemCard({
  item,
  inLaundry,
  favorite,
  onOpen,
  onToggleLaundry,
  onToggleFavorite,
}: {
  item: Item;
  inLaundry: boolean;
  favorite: boolean;
  onOpen: (item: Item) => void;
  onToggleLaundry: (id: string) => void;
  onToggleFavorite: (id: string) => void;
}) {
  const badge = itemBadge(item);

  return (
    <article className={`item-card ${inLaundry ? "item-card--laundry" : ""}`}>
      <div className="item-card__media">
        <button
          type="button"
          className="item-card__image-btn"
          onClick={() => onOpen(item)}
          aria-label={`Open ${item.name}`}
        >
          <ItemImage item={item} className="item-card__img" />
        </button>
        <div className="item-card__badges">
          <span className={`badge badge--${badge.tone}`}>{badge.label}</span>
          <QtyBadge item={item} />
          <ConditionChip item={item} />
          <FlagBadges item={item} />
        </div>
        <div className="item-card__actions">
          <button
            type="button"
            className={`icon-btn icon-btn--on-image ${favorite ? "is-active" : ""}`}
            onClick={() => onToggleFavorite(item.id)}
            aria-label={favorite ? `Remove ${item.name} from favourites` : `Favourite ${item.name}`}
            aria-pressed={favorite}
            title={favorite ? "Remove from favourites" : "Add to favourites"}
          >
            <Heart size={16} fill={favorite ? "currentColor" : "none"} aria-hidden />
          </button>
          <button
            type="button"
            className={`icon-btn icon-btn--on-image ${inLaundry ? "is-laundry" : ""}`}
            onClick={() => onToggleLaundry(item.id)}
            aria-label={inLaundry ? `Mark ${item.name} clean` : `Add ${item.name} to laundry`}
            aria-pressed={inLaundry}
            title={inLaundry ? "In laundry — tap to mark clean" : "Add to laundry"}
          >
            <ShoppingBasket size={16} aria-hidden />
          </button>
        </div>
        {inLaundry && <span className="item-card__laundry-flag">In laundry</span>}
      </div>
      <button type="button" className="item-card__body" onClick={() => onOpen(item)}>
        <span className="item-card__name">{item.name}</span>
        <span className="item-card__meta">
          <span className="swatch swatch--sm" style={{ background: item.colorHex }} aria-hidden />
          <span>{item.colorLabel}</span>
          <span className="dot-sep" aria-hidden>·</span>
          <span>{SUBCATEGORY_LABELS[item.subcategory]}</span>
          <span className="dot-sep" aria-hidden>·</span>
          <span>{useTypeLabel(itemUseType(item))}</span>
        </span>
      </button>
    </article>
  );
}
