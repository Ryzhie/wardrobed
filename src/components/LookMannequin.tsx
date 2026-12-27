import { useId, useState, type CSSProperties } from "react";
import type { GarmentStyling, Item, Outfit } from "../types";
import { itemById } from "../data/items";
import {
  STAGE_H,
  STAGE_W,
  contentBox,
  placeBottom,
  placeLayer,
  placeTie,
  placeTop,
  wornHitBox,
  type StageBox,
} from "./mannequinFit";
import { hasWornVariant, stylingVariantKey, wornSprite, wornSpriteCompact } from "./wornSprites";
import figureUrl from "../assets/mannequin/figure.svg";
import "../mannequin.css";

type Role = "top" | "bottom" | "layer" | "tie";

type OutfitWithLayers = Outfit & { layerIds?: string[] };

/** Layer ids inner-to-outer; supports both `layerIds` and the legacy `layerId`. */
function layerIdsFor(outfit: Outfit): string[] {
  const raw = (outfit as OutfitWithLayers).layerIds;
  if (Array.isArray(raw) && raw.length > 0) {
    const ids = raw.filter((id): id is string => typeof id === "string" && id.length > 0);
    if (ids.length > 0) return Array.from(new Set(ids));
  }
  return outfit.layerId ? [outfit.layerId] : [];
}

function boxStyle(box: StageBox): CSSProperties {
  return {
    left: `${(box.left / STAGE_W) * 100}%`,
    top: `${(box.top / STAGE_H) * 100}%`,
    width: `${(box.width / STAGE_W) * 100}%`,
    height: `${(box.height / STAGE_H) * 100}%`,
  };
}

/** Position a full-stage 600x750 sprite inside a smaller hit-zone box so it stays aligned to the stage. */
function stageImgStyle(box: StageBox): CSSProperties {
  return {
    left: `${(-box.left / box.width) * 100}%`,
    top: `${(-box.top / box.height) * 100}%`,
    width: `${(STAGE_W / box.width) * 100}%`,
    height: `${(STAGE_H / box.height) * 100}%`,
  };
}

function imgStyle(item: Item): CSSProperties {
  const c = contentBox(item);
  return {
    width: `${100 / c.w}%`,
    height: `${100 / c.h}%`,
    left: `${(-c.x / c.w) * 100}%`,
    top: `${(-c.y / c.h) * 100}%`,
  };
}

function TiePlaceholder({ item }: { item: Item }) {
  const uid = useId().replace(/:/g, "");
  const stripe = item.secondaryHex ?? "#d9a6c9";
  return (
    <svg className="mannequin__tie-svg" viewBox="0 0 100 300" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <clipPath id={`${uid}-tie`}>
          <path d="M36 0 L64 0 L69 24 L58 38 L42 38 L31 24 Z" />
          <path d="M42 38 L58 38 L75 150 L62 288 L50 300 L38 288 L25 150 Z" />
        </clipPath>
        <linearGradient id={`${uid}-shade`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="rgba(255,255,255,0.16)" />
          <stop offset="0.45" stopColor="rgba(255,255,255,0)" />
          <stop offset="1" stopColor="rgba(0,0,0,0.28)" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${uid}-tie)`}>
        <rect x="0" y="0" width="100" height="300" fill={item.colorHex} />
        <g stroke={stripe} strokeWidth="9" opacity="0.92">
          <line x1="8" y1="44" x2="92" y2="-6" />
          <line x1="4" y1="92" x2="96" y2="38" />
          <line x1="4" y1="140" x2="96" y2="86" />
          <line x1="4" y1="188" x2="96" y2="134" />
          <line x1="4" y1="236" x2="96" y2="182" />
          <line x1="4" y1="284" x2="96" y2="230" />
          <line x1="10" y1="322" x2="92" y2="274" />
        </g>
        <rect x="0" y="0" width="100" height="300" fill={`url(#${uid}-shade)`} />
      </g>
    </svg>
  );
}

/** Flat-lay fallback used for custom items or when a worn sprite is unavailable. */
function PieceImage({ item, loading }: { item: Item; loading: "eager" | "lazy" }) {
  const [failed, setFailed] = useState(false);
  if (!item.image || failed) {
    if (item.category === "accessory") return <TiePlaceholder item={item} />;
    return (
      <span
        className="mannequin__fallback"
        style={{ background: `linear-gradient(160deg, ${item.colorHex}dd, ${item.colorHex}99)` }}
      >
        {item.shortName}
      </span>
    );
  }
  return (
    <img
      src={item.image}
      alt=""
      style={imgStyle(item)}
      loading={loading}
      decoding="async"
      {...{ fetchpriority: loading === "eager" ? "high" : "low" }}
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

function Piece({
  item,
  role,
  wornBox,
  flatBox,
  loading,
  size,
  onOpenItem,
  zIndex,
  variant,
}: {
  item: Item;
  role: Role;
  wornBox: StageBox;
  flatBox: StageBox;
  loading: "eager" | "lazy";
  size: "hero" | "compact";
  onOpenItem?: (item: Item) => void;
  zIndex?: number;
  variant?: string;
}) {
  const [failed, setFailed] = useState(false);
  const sprite = size === "compact" ? wornSpriteCompact(item.id, variant) : wornSprite(item.id, variant);
  const resolvedVariant = variant && hasWornVariant(item.id, variant) ? variant : "base";
  const useWorn = Boolean(sprite) && !failed;
  const box = useWorn ? wornBox : flatBox;
  const cls = `mannequin__piece mannequin__piece--${role} ${useWorn ? "mannequin__piece--worn" : "mannequin__piece--flat"}`;
  const style: CSSProperties = { ...boxStyle(box), ...(zIndex !== undefined ? { zIndex } : null) };
  const content = useWorn ? (
    <img
      className="mannequin__sprite"
      src={sprite}
      alt=""
      style={stageImgStyle(box)}
      loading={loading}
      decoding="async"
      {...{ fetchpriority: loading === "eager" ? "high" : "low" }}
      draggable={false}
      data-variant={resolvedVariant}
      onError={() => setFailed(true)}
    />
  ) : (
    <PieceImage item={item} loading={loading} />
  );
  if (onOpenItem) {
    return (
      <button
        type="button"
        className={cls}
        style={style}
        data-item-id={item.id}
        data-variant={resolvedVariant}
        onClick={() => onOpenItem(item)}
        aria-label={`View ${item.name}`}
      >
        {content}
      </button>
    );
  }
  return (
    <div className={cls} style={style} data-item-id={item.id} data-variant={resolvedVariant}>
      {content}
    </div>
  );
}

export function LookMannequin({
  outfit,
  items,
  size = "hero",
  showLayer = true,
  loading = "lazy",
  onOpenItem,
  className = "",
  styling,
}: {
  outfit: Outfit;
  items: Item[];
  size?: "hero" | "compact";
  showLayer?: boolean;
  loading?: "eager" | "lazy";
  onOpenItem?: (item: Item) => void;
  className?: string;
  /** Optional per-item styling overrides; merged over `outfit.styling`. */
  styling?: Record<string, GarmentStyling>;
}) {
  const top = itemById(items, outfit.topId);
  const bottom = itemById(items, outfit.bottomId);
  const layers = showLayer
    ? layerIdsFor(outfit)
        .map((id) => itemById(items, id))
        .filter((item): item is Item => Boolean(item))
    : [];
  const tie = itemById(items, outfit.accessoryId);
  const styleMap: Record<string, GarmentStyling> = { ...(outfit.styling ?? {}), ...(styling ?? {}) };
  const variantFor = (item: Item): string | undefined => stylingVariantKey(styleMap[item.id]);

  if (!top || !bottom) {
    return (
      <div className={`mannequin mannequin--${size} mannequin--missing ${className}`.trim()} role="img" aria-label="Look unavailable">
        <span>Some pieces in this look are no longer in your wardrobe.</span>
      </div>
    );
  }

  const topBox = placeTop(top);
  const bottomBox = placeBottom(bottom);
  const layerBoxes: { item: Item; flatBox: StageBox }[] = [];
  let prevBox = topBox;
  for (const layer of layers) {
    const flatBox = placeLayer(layer, prevBox);
    layerBoxes.push({ item: layer, flatBox });
    prevBox = flatBox;
  }
  const outerLayer = layers.length ? layers[layers.length - 1] : undefined;
  const tieBox = tie ? placeTie(tie, topBox, outerLayer) : null;
  const shown = [top, bottom, ...layers, tie].filter((x): x is Item => Boolean(x));
  const label = `Look on the mannequin: ${shown.map((item) => item.name).join(", ")}`;
  const topVariant = variantFor(top);
  const bottomVariant = variantFor(bottom);
  const tieVariant = tie ? variantFor(tie) : undefined;

  return (
    <figure className={`mannequin mannequin--${size} ${className}`.trim()} aria-label={label}>
      <div className="mannequin__backdrop" aria-hidden="true">
        <img className="mannequin__figure" src={figureUrl} alt="" decoding="async" draggable={false} />
      </div>
      <div className="mannequin__floor" aria-hidden="true" />
      <div className="mannequin__grain" aria-hidden="true" />
      <div className="mannequin__pieces">
        <Piece
          key={`bottom-${bottom.id}-${bottomVariant ?? "base"}`}
          item={bottom}
          role="bottom"
          wornBox={wornHitBox(bottom, "bottom")}
          flatBox={bottomBox}
          loading={loading}
          size={size}
          onOpenItem={onOpenItem}
          variant={bottomVariant}
        />
        <Piece
          key={`top-${top.id}-${topVariant ?? "base"}`}
          item={top}
          role="top"
          wornBox={wornHitBox(top, "top")}
          flatBox={topBox}
          loading={loading}
          size={size}
          onOpenItem={onOpenItem}
          variant={topVariant}
        />
        {tie && tieBox && (
          <Piece
            key={`tie-${tie.id}-${tieVariant ?? "base"}`}
            item={tie}
            role="tie"
            wornBox={wornHitBox(tie, "tie")}
            flatBox={tieBox}
            loading={loading}
            size={size}
            onOpenItem={onOpenItem}
            variant={tieVariant}
          />
        )}
        {layerBoxes.map(({ item, flatBox }, index) => {
          const layerVariant = variantFor(item);
          return (
            <Piece
              key={`layer-${item.id}-${index}-${layerVariant ?? "base"}`}
              item={item}
              role="layer"
              wornBox={wornHitBox(item, "layer")}
              flatBox={flatBox}
              loading={loading}
              size={size}
              onOpenItem={onOpenItem}
              zIndex={5 + index}
              variant={layerVariant}
            />
          );
        })}
      </div>
    </figure>
  );
}
