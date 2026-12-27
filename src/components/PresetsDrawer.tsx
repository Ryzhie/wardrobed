import { useEffect } from "react";
import { Bookmark, CalendarPlus, Check, Copy, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Item, OutfitSlot, Preset, RuleSet } from "../types";
import { itemById, itemLabel } from "../data/items";
import { slotAllowsItem } from "../lib/outfits";

export function PresetsDrawer({
  open,
  presets,
  items,
  slots,
  dressPack = "uniform",
  rules,
  onClose,
  onApply,
  onAddToWeek,
  onEdit,
  onDuplicate,
  onDelete,
  onNew,
}: {
  open: boolean;
  presets: Preset[];
  items: Item[];
  slots: OutfitSlot[];
  dressPack?: "uniform" | "smart" | null;
  rules: RuleSet;
  onClose: () => void;
  onApply: (preset: Preset, slot: OutfitSlot) => void;
  onAddToWeek: (preset: Preset) => void;
  onEdit: (preset: Preset) => void;
  onDuplicate: (preset: Preset) => void;
  onDelete: (preset: Preset) => void;
  onNew: () => void;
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

  const presetItems = (preset: Preset) =>
    [preset.topId, preset.bottomId, ...(preset.layerIds ?? []), preset.accessoryId]
      .map((id) => itemById(items, id))
      .filter((item): item is Item => Boolean(item));

  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="presets-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="drawer__head">
          <div>
            <h2 id="presets-title">Presets</h2>
            <p className="drawer__lede">
              {presets.length === 0
                ? "Your own saved looks — make as many as you like."
                : `${presets.length} saved preset${presets.length === 1 ? "" : "s"}. Apply one to Today, add it to the week, or edit it.`}
            </p>
          </div>
          <button type="button" className="modal__close modal__close--static" onClick={onClose} aria-label="Close presets">
            <X size={19} aria-hidden />
          </button>
        </header>

        <div className="drawer__reminder preset-guide">
          <Bookmark size={17} aria-hidden />
          <div>
            <strong>What you can do with a preset</strong>
            <ul className="preset-guide__list">
              <li>
                <strong>
                  Use at home / {dressPack === "uniform" ? "school" : dressPack === "smart" ? "smart casual" : "out"}
                </strong>{" "}
                — puts it straight on today&apos;s look card.
              </li>
              <li>
                <strong>Add to week</strong> — plans it into the next matching slot.
              </li>
              <li>
                <strong>Edit</strong> — opens it in the editor to tweak pieces, styling or the inner layer.
              </li>
              <li>
                <strong>Duplicate / Delete</strong> — keep a variant or clear it out.
              </li>
            </ul>
          </div>
        </div>

        <div className="drawer__body">
          {presets.length === 0 ? (
            <div className="drawer__empty">
              <span className="drawer__empty-icon">
                <Bookmark size={28} aria-hidden />
              </span>
              <h3>No presets yet.</h3>
              <p>
                Build a look in the editor and tap <strong>Save preset</strong>, or save any look card with the{" "}
                <strong>Preset</strong> button. A preset keeps its layers, tie, styling and inner layer.
              </p>
              <button type="button" className="btn btn--primary" onClick={onNew}>
                <Plus size={15} aria-hidden /> New preset
              </button>
            </div>
          ) : (
            <ul className="preset-list">
              {presets.map((preset) => {
                const pieces = presetItems(preset);
                const stylingCount = preset.styling ? Object.keys(preset.styling).length : 0;
                const fittingSlots = slots.filter(
                  (slot) => pieces.length > 0 && pieces.every((item) => slotAllowsItem(item, slot, rules)),
                );
                return (
                  <li key={preset.id} className="preset-row" data-preset-id={preset.id}>
                    <div className="preset-row__head">
                      <div className="preset-row__title">
                        <h3>{preset.name}</h3>
                        <p className="preset-row__meta">
                          {pieces.map((item) => itemLabel(item)).join(" · ") || "Pieces unavailable"}
                          {preset.inner ? ` · ${preset.inner === "vest" ? "Vest" : "Thermal"}` : ""}
                          {stylingCount > 0 ? ` · ${stylingCount} styled` : ""}
                        </p>
                      </div>
                      <div className="preset-row__icon-actions">
                        <button
                          type="button"
                          className="btn btn--icon"
                          onClick={() => onEdit(preset)}
                          title="Edit preset"
                          aria-label={`Edit ${preset.name}`}
                        >
                          <Pencil size={15} aria-hidden />
                        </button>
                        <button
                          type="button"
                          className="btn btn--icon"
                          onClick={() => onDuplicate(preset)}
                          title="Duplicate preset"
                          aria-label={`Duplicate ${preset.name}`}
                        >
                          <Copy size={15} aria-hidden />
                        </button>
                        <button
                          type="button"
                          className="btn btn--icon"
                          onClick={() => onDelete(preset)}
                          title="Delete preset"
                          aria-label={`Delete ${preset.name}`}
                        >
                          <Trash2 size={15} aria-hidden />
                        </button>
                      </div>
                    </div>
                    <div className="preset-row__actions">
                      {fittingSlots.map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => onApply(preset, slot)}
                        >
                          <Check size={14} aria-hidden />{" "}
                          {slot === "out"
                            ? "Use out"
                            : slot === "home"
                              ? "Use at home"
                              : dressPack === "smart"
                                ? "Use smart"
                                : "Use at school"}
                        </button>
                      ))}
                      {fittingSlots.length === 0 && (
                        <span className="preset-row__hint">Not for today&apos;s slots — add it to the week instead.</span>
                      )}
                      <button type="button" className="btn btn--secondary btn--sm" onClick={() => onAddToWeek(preset)}>
                        <CalendarPlus size={14} aria-hidden /> Add to week
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <footer className="drawer__foot">
          <p>Presets are saved on this device — as many as you like.</p>
          {presets.length > 0 && (
            <button type="button" className="btn btn--primary btn--full" onClick={onNew}>
              <Plus size={16} aria-hidden /> New preset
            </button>
          )}
        </footer>
      </aside>
    </div>
  );
}
