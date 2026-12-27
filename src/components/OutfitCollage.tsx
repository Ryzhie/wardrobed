import type { Item, Outfit } from "../types";
import { itemById, itemLabel } from "../data/items";
import { ItemImage } from "./ItemImage";

function CollageTile({
  item,
  role,
  compact,
  onItemClick,
}: {
  item: Item;
  role: string;
  compact?: boolean;
  onItemClick?: (item: Item) => void;
}) {
  const content = (
    <>
      <span className="collage-tile__role">{role}</span>
      <span className="collage-tile__image">
        <ItemImage item={item} className="collage-tile__img" />
      </span>
      <span className="collage-tile__caption">
        <span className="swatch swatch--sm" style={{ background: item.colorHex }} aria-hidden />
        <span>{itemLabel(item)}</span>
      </span>
    </>
  );

  if (onItemClick) {
    return (
      <button
        type="button"
        className={`collage-tile ${compact ? "collage-tile--compact" : ""}`}
        data-item-id={item.id}
        onClick={() => onItemClick(item)}
        aria-label={`View ${item.name}`}
      >
        {content}
      </button>
    );
  }
  return <div className={`collage-tile ${compact ? "collage-tile--compact" : ""}`}>{content}</div>;
}

export function OutfitCollage({
  outfit,
  items,
  compact = false,
  onItemClick,
}: {
  outfit: Outfit;
  items: Item[];
  compact?: boolean;
  onItemClick?: (item: Item) => void;
}) {
  const top = itemById(items, outfit.topId);
  const bottom = itemById(items, outfit.bottomId);
  const layer = itemById(items, outfit.layerId);
  const accessory = itemById(items, outfit.accessoryId);
  const extras = [layer, accessory].filter((x): x is Item => Boolean(x));

  if (!top || !bottom) {
    return (
      <div className="collage collage--missing">
        <span>Some pieces in this look are no longer in your wardrobe.</span>
      </div>
    );
  }

  return (
    <div className={`collage ${compact ? "collage--compact" : ""}`}>
      <div className="collage__main">
        <CollageTile item={top} role="Top" compact={compact} onItemClick={onItemClick} />
        <CollageTile item={bottom} role="Bottom" compact={compact} onItemClick={onItemClick} />
      </div>
      {extras.length > 0 && (
        <div className={`collage__extras ${extras.length === 1 ? "collage__extras--single" : ""}`}>
          {extras.map((item) => (
            <CollageTile
              key={item.id}
              item={item}
              role={item.category === "accessory" ? "Tie" : "Layer"}
              compact={compact}
              onItemClick={onItemClick}
            />
          ))}
        </div>
      )}
    </div>
  );
}
