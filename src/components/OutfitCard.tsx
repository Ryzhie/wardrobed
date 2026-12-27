import { ArrowRight, Sparkles, Thermometer } from "lucide-react";
import type { Item, Outfit } from "../types";
import { outfitInner, outfitItems, outfitLayerIds, outfitShortTitle } from "../lib/outfits";
import { asV2 } from "./v2";
import { LookMannequin } from "./LookMannequin";

export function OutfitCard({
  outfit,
  items,
  onUse,
  onOpenItem,
  active = false,
  actionLabel = "Use this look",
}: {
  outfit: Outfit;
  items: Item[];
  onUse?: (outfit: Outfit) => void;
  onOpenItem?: (item: Item) => void;
  active?: boolean;
  actionLabel?: string;
}) {
  const hasNeglected = outfitItems(outfit, items).some((item) => asV2(item).neglected);
  const extras = [...outfitLayerIds(outfit), outfit.accessoryId]
    .filter((id): id is string => Boolean(id))
    .map((id) => items.find((item) => item.id === id)?.shortName)
    .filter((name): name is string => Boolean(name));
  return (
    <article className={`outfit-card ${active ? "outfit-card--active" : ""}`}>
      <div className="outfit-card__top">
        <span className="outfit-card__label">
          {outfit.slot === "home"
            ? "Home"
            : outfit.slot === "out"
              ? "Out"
              : outfit.dayType === "formal"
                ? "Formal"
                : "Smart casual"}
          {hasNeglected && <span className="badge badge--neglected">Neglected</span>}
        </span>
        <span className="score-pill">
          <Sparkles size={12} aria-hidden /> {outfit.score}%
        </span>
      </div>
      <LookMannequin outfit={outfit} items={items} size="compact" loading="lazy" onOpenItem={onOpenItem} />
      <div className="outfit-card__body">
        <h3>{outfitShortTitle(outfit, items)}</h3>
        {extras.length > 0 && <p>{extras.join(" · ")}</p>}
        {outfitInner(outfit) && (
          <span
            className="style-chip style-chip--thermal"
            title={outfitInner(outfit) === "vest" ? "Vest inner layer worn under the top" : "Thermal base layer worn under the top"}
          >
            <Thermometer size={13} aria-hidden /> {outfitInner(outfit) === "vest" ? "Vest" : "Thermal"}
          </span>
        )}
      </div>
      {onUse && (
        <button type="button" className="btn btn--secondary btn--full" onClick={() => onUse(outfit)}>
          {actionLabel} <ArrowRight size={15} aria-hidden />
        </button>
      )}
    </article>
  );
}
