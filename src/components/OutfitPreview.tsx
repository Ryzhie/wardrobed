import type { Item, Outfit } from "../types";
import { outfitItems, outfitShortTitle, outfitTitle } from "../lib/outfits";
import { ItemImage } from "./ItemImage";

export function outfitSlotLabel(outfit: Outfit): string {
  if (outfit.slot === "home") return "Home";
  if (outfit.slot === "out") return "Out";
  return outfit.dayType === "formal" ? "Formal" : "Smart";
}

export function OutfitPreview({
  outfit,
  items,
  onOpen,
  ariaLabel,
  showScore = false,
  className = "",
}: {
  outfit: Outfit;
  items: Item[];
  onOpen?: () => void;
  ariaLabel?: string;
  showScore?: boolean;
  className?: string;
}) {
  const pieces = outfitItems(outfit, items);
  const shortTitle = outfitShortTitle(outfit, items);
  const fullTitle = outfitTitle(outfit, items);
  const content = (
    <>
      <span className="look-preview__head">
        <span className="look-preview__slot">{outfitSlotLabel(outfit)}</span>
        {showScore && <span className="look-preview__score">{outfit.score}</span>}
      </span>
      <span className="look-preview__pieces">
        {pieces.map((piece) => (
          <span key={piece.id} className="look-preview__piece" title={piece.name}>
            <ItemImage item={piece} />
          </span>
        ))}
      </span>
      <span className="look-preview__title" title={fullTitle}>
        {shortTitle}
      </span>
    </>
  );
  if (onOpen) {
    return (
      <button
        type="button"
        className={`look-preview look-preview--button ${className}`}
        onClick={onOpen}
        aria-label={ariaLabel ?? `Open look: ${fullTitle}`}
      >
        {content}
      </button>
    );
  }
  return (
    <div className={`look-preview ${className}`} title={fullTitle}>
      {content}
    </div>
  );
}
