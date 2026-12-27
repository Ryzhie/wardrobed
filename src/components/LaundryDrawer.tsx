import { useEffect } from "react";
import { Check, ClipboardCheck, ShoppingBasket, TriangleAlert, X } from "lucide-react";
import type { Item } from "../types";
import { itemLabel } from "../data/items";
import { asV2, itemContexts } from "./v2";
import { ItemImage } from "./ItemImage";

export function LaundryDrawer({
  open,
  items,
  laundry,
  dressPack = "uniform",
  onClose,
  onToggleLaundry,
  onMarkAllClean,
  onOpenItem,
}: {
  open: boolean;
  items: Item[];
  laundry: string[];
  dressPack?: "uniform" | "smart" | null;
  onClose: () => void;
  onToggleLaundry: (id: string) => void;
  onMarkAllClean: () => void;
  onOpenItem: (item: Item) => void;
}) {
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

  if (!open) return null;

  const laundryItems = items.filter((item) => laundry.includes(item.id));
  const dressItems = dressPack
    ? laundryItems.filter((item) => itemContexts(item).includes("dress"))
    : [];
  const wornInLaundry = laundryItems.filter((item) => asV2(item).condition === "worn");
  const dressLabel = dressPack === "smart" ? "smart-casual" : "uniform";

  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="laundry-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="drawer__head">
          <div>
            <h2 id="laundry-title">Laundry basket</h2>
            <p className="drawer__lede">
              {laundryItems.length === 0
                ? "Nothing in here. Everything is clean and available."
                : `${laundryItems.length} piece${laundryItems.length === 1 ? "" : "s"} in laundry. Mark them clean when they're back.`}
            </p>
          </div>
          <button type="button" className="modal__close modal__close--static" onClick={onClose} aria-label="Close laundry basket">
            <X size={19} aria-hidden />
          </button>
        </header>

        {dressItems.length > 0 && (
          <div className="drawer__warning">
            <TriangleAlert size={17} aria-hidden />
            <div>
              <strong>
                {dressItems.length} {dressLabel} piece{dressItems.length === 1 ? "" : "s"} in laundry
              </strong>
              <p>{dressItems.map((item) => itemLabel(item)).join(", ")} — outfit picks will avoid these until they&apos;re clean.</p>
            </div>
          </div>
        )}

        {laundryItems.length > 0 && (
          <div className="drawer__reminder">
            <ClipboardCheck size={17} aria-hidden />
            <p>
              While the basket&apos;s full{wornInLaundry.length > 0 ? `, give the ${wornInLaundry.length} worn piece${wornInLaundry.length === 1 ? "" : "s"} in here a once-over` : ", give the condition a quick check"} — look for fading, thinning fabric or fit that&apos;s changing before it&apos;s needed again.
            </p>
          </div>
        )}

        <div className="drawer__body">
          {laundryItems.length === 0 ? (
            <div className="drawer__empty">
              <span className="drawer__empty-icon">
                <ShoppingBasket size={28} aria-hidden />
              </span>
              <h3>The basket is empty.</h3>
              <p>Tap the basket icon on any item in your wardrobe to put it in laundry. It will disappear from outfit suggestions straight away.</p>
            </div>
          ) : (
            <ul className="laundry-list">
              {laundryItems.map((item) => (
                <li key={item.id} className="laundry-row">
                  <button
                    type="button"
                    className="laundry-row__thumb"
                    onClick={() => {
                      onClose();
                      onOpenItem(item);
                    }}
                    aria-label={`View ${item.name}`}
                  >
                    <ItemImage item={item} />
                  </button>
                  <div className="laundry-row__text">
                    <p className="laundry-row__name">{item.name}</p>
                    <p className="laundry-row__meta">
                      {itemContexts(item).includes("dress")
                        ? dressPack === "smart"
                          ? "Smart casual"
                          : "Uniform-safe"
                        : "Casual pool"}{" "}
                      · {item.colorLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => onToggleLaundry(item.id)}
                  >
                    <Check size={14} aria-hidden /> Mark clean
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <footer className="drawer__foot">
          <p>Laundry is saved on this device, so it stays put when you come back.</p>
          {laundryItems.length > 0 && (
            <button type="button" className="btn btn--primary btn--full" onClick={onMarkAllClean}>
              <Check size={16} aria-hidden /> Mark all clean
            </button>
          )}
        </footer>
      </aside>
    </div>
  );
}
