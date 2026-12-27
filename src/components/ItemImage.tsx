import { useEffect, useState } from "react";
import { Footprints, Layers, Shirt, Tag } from "lucide-react";
import type { Item } from "../types";

function PlaceholderIcon({ category }: { category: Item["category"] }) {
  if (category === "bottom") return <Footprints size={28} strokeWidth={1.5} aria-hidden />;
  if (category === "layer") return <Layers size={28} strokeWidth={1.5} aria-hidden />;
  if (category === "accessory") return <Tag size={28} strokeWidth={1.5} aria-hidden />;
  return <Shirt size={28} strokeWidth={1.5} aria-hidden />;
}

export function ItemImage({
  item,
  className = "",
  showPlaceholderLabel = false,
  fetchPriority = "low",
}: {
  item: Item;
  className?: string;
  showPlaceholderLabel?: boolean;
  fetchPriority?: "high" | "low" | "auto";
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [item.image]);

  if (item.image && !failed) {
    return (
      <img
        src={item.image}
        alt={item.name}
        className={className}
        loading="lazy"
        decoding="async"
        {...{ fetchpriority: fetchPriority }}
        draggable={false}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div
      className={`item-placeholder ${className}`}
      style={{
        background: `linear-gradient(145deg, ${item.colorHex}22, ${item.colorHex}0d)`,
      }}
      role="img"
      aria-label={item.name}
    >
      <span className="item-placeholder__icon" style={{ color: item.colorHex }}>
        <PlaceholderIcon category={item.category} />
      </span>
      {showPlaceholderLabel && <span className="item-placeholder__label">{item.shortName}</span>}
    </div>
  );
}
