import { useDeferredValue, useEffect, useMemo } from "react";
import {
  CalendarPlus,
  Check,
  ClipboardCheck,
  CloudSun,
  Copy,
  Luggage,
  Minus,
  Plus,
  Repeat2,
  RotateCcw,
  Snowflake,
  Sparkles,
  Sun,
  TriangleAlert,
  X,
} from "lucide-react";
import type {
  Item,
  LearningProfile,
  LuggageSize,
  Outfit,
  RuleSet,
  TripOccasion,
  TripSettings,
  WearRecord,
  WeatherMode,
} from "../types";
import { itemById } from "../data/items";
import { weatherLabel, type LondonDate } from "../lib/date";
import { outfitInner, outfitLayerIds, outfitShortTitle } from "../lib/outfits";
import {
  CATEGORY_ORDER,
  CATEGORY_PLURALS,
  LUGGAGE_LABELS,
  LUGGAGE_SPECS,
  MAX_TRIP_DAYS,
  MIN_TRIP_DAYS,
  TRIP_OCCASION_LABELS,
  defaultTripSettings,
  normalizeTripSettings,
  planTrip,
  tripChecklistText,
  tripDressPackLabel,
  tripOccasionDescription,
  type TripLook,
  type TripPlan,
} from "../lib/packing";
import { LookMannequin } from "./LookMannequin";
import { ItemImage } from "./ItemImage";

function WeatherIcon({ weather, size = 13 }: { weather: WeatherMode; size?: number }) {
  if (weather === "cold") return <Snowflake size={size} aria-hidden />;
  if (weather === "mild") return <CloudSun size={size} aria-hidden />;
  return <Sun size={size} aria-hidden />;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the textarea fallback
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "0";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function travelReason(outfit: Outfit): string | undefined {
  const generic = outfit.reasons.find(
    (reason) => !/dress code|dress-code|smart-casual pick|Monday\/Tuesday|Wednesday–Friday/i.test(reason),
  );
  return generic ?? outfit.reasons[0];
}

function TripLookCard({
  look,
  items,
  onOpenItem,
}: {
  look: TripLook;
  items: Item[];
  onOpenItem: (item: Item) => void;
}) {
  const outfit = look.outfit;
  const badgeTone = look.occasion === "formal" ? "formal" : look.occasion === "smart" ? "smart" : "weekend";
  if (!outfit) {
    return (
      <section className="travel-look travel-look--missing">
        <div className="travel-look__head">
          <span className={`badge badge--${badgeTone}`}>{look.label}</span>
        </div>
        <p className="travel-look__missing">
          <TriangleAlert size={14} aria-hidden /> {look.missingReason ?? "No clean look available for this day."}
        </p>
      </section>
    );
  }
  const inner = outfitInner(outfit);
  const extras = [
    ...outfitLayerIds(outfit)
      .map((id) => itemById(items, id))
      .filter((item): item is Item => Boolean(item))
      .map((item) => item.shortName),
    ...(outfit.accessoryId
      ? [itemById(items, outfit.accessoryId)?.shortName].filter((name): name is string => Boolean(name))
      : []),
    ...(inner ? [inner === "vest" ? "Vest" : "Thermal"] : []),
  ];
  return (
    <section className="travel-look">
      <div className="travel-look__head">
        <span className={`badge badge--${badgeTone}`}>{look.label}</span>
        <span className="score-pill">
          <Sparkles size={12} aria-hidden /> {outfit.score}%
        </span>
      </div>
      <div className="travel-look__main">
        <div className="travel-look__mannequin">
          <LookMannequin outfit={outfit} items={items} size="compact" loading="lazy" onOpenItem={onOpenItem} />
        </div>
        <div className="travel-look__info">
          <h4>{outfitShortTitle(outfit, items)}</h4>
          {extras.length > 0 && <p className="travel-look__extras">{extras.join(" · ")}</p>}
          {outfit.checks && outfit.checks.length > 0 && (
            <ul className="travel-checks" aria-label={`Five-check scorecard for the ${look.label.toLowerCase()}`}>
              {outfit.checks.map((check) => (
                <li key={check.key} className="travel-check" aria-label={`${check.label}: ${check.score} of 5`}>
                  <span className="travel-check__label" aria-hidden="true">
                    {check.label}
                  </span>
                  <span className="travel-check__dots" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <span key={n} className={`travel-dot ${n <= check.score ? "is-on" : ""}`} />
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {outfit.reasons.length > 0 && <p className="travel-look__reason">{travelReason(outfit)}</p>}
        </div>
      </div>
    </section>
  );
}

export function TravelPlanner({
  open,
  items,
  laundry,
  worn,
  today,
  learning,
  rules,
  trip,
  checklist,
  onTripChange,
  onChecklistChange,
  onSaveToWeek,
  onOpenItem,
  onClose,
  toast,
}: {
  open: boolean;
  items: Item[];
  laundry: string[];
  worn: Record<string, WearRecord>;
  today: LondonDate;
  learning?: LearningProfile;
  rules: RuleSet;
  trip: TripSettings;
  checklist: Record<string, boolean>;
  onTripChange: (trip: TripSettings) => void;
  onChecklistChange: (checklist: Record<string, boolean>) => void;
  onSaveToWeek: (plan: TripPlan) => void;
  onOpenItem: (item: Item) => void;
  onClose: () => void;
  toast: (message: string) => void;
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

  const deferredTrip = useDeferredValue(trip);
  const plan = useMemo(() => {
    if (!open) return null;
    return planTrip({ items, laundry, worn, todayIso: today.isoDate, learning, rules, trip: deferredTrip });
  }, [open, items, laundry, worn, today.isoDate, learning, rules, deferredTrip]);

  if (!open || !plan) return null;

  const settings = normalizeTripSettings(trip);
  const activePlan: TripPlan = {
    ...plan,
    trip: { ...plan.trip, name: settings.name },
  };
  const packedCount = activePlan.packingList.filter((row) => checklist[row.itemId]).length;
  const repeated = activePlan.rewearPlan.filter((entry) => entry.repeated);
  const singleWear = activePlan.rewearPlan.filter((entry) => !entry.repeated);
  const suitcase = activePlan.suitcase;

  function update(patch: Partial<TripSettings>) {
    onTripChange(normalizeTripSettings({ ...settings, ...patch }));
  }

  function setDays(next: number) {
    update({ days: Math.max(MIN_TRIP_DAYS, Math.min(MAX_TRIP_DAYS, next)) });
  }

  function toggleCheck(itemId: string) {
    const next = { ...checklist };
    if (next[itemId]) delete next[itemId];
    else next[itemId] = true;
    onChecklistChange(next);
  }

  async function handleCopy() {
    const text = tripChecklistText(activePlan, { checklist });
    const ok = await copyText(text);
    toast(ok ? "Checklist copied to clipboard." : "Couldn't copy the checklist. Try again.");
  }

  function handleReset() {
    onTripChange(defaultTripSettings());
    onChecklistChange({});
    toast("Trip reset to the default 5-day carry-on.");
  }

  return (
    <div className="drawer-backdrop travel-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="travel-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="travel-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="travel-modal__head">
          <div className="travel-modal__head-copy">
            <p className="eyebrow">Travel capsule</p>
            <h2 id="travel-title">
              Pack light, look sorted<span className="display-title__dot">.</span>
            </h2>
            <p className="travel-modal__lede">
              A deterministic capsule from your clean wardrobe: day-by-day looks, a packing checklist and a re-wear
              plan.
            </p>
          </div>
          <button
            type="button"
            className="modal__close modal__close--static travel-close"
            onClick={onClose}
            aria-label="Close travel planner"
          >
            <X size={18} aria-hidden />
          </button>
        </header>

        <div className="travel-modal__body">
          <section className="travel-setup" aria-labelledby="travel-setup-title">
            <div className="travel-setup__head">
              <h3 id="travel-setup-title">Trip setup</h3>
              <div className="travel-setup__chips">
                <span className="chip">{tripDressPackLabel(rules)}</span>
                <span className="chip">
                  {settings.days} day{settings.days === 1 ? "" : "s"} · {TRIP_OCCASION_LABELS[settings.occasions]} ·{" "}
                  {LUGGAGE_LABELS[settings.luggage]}
                </span>
              </div>
            </div>
            <div className="travel-setup__grid">
              <label className="field travel-field travel-field--name">
                <span className="field__label">
                  Trip name <em>optional</em>
                </span>
                <input
                  type="text"
                  value={settings.name}
                  maxLength={48}
                  placeholder="e.g. Weekend in Lisbon"
                  onChange={(event) => update({ name: event.target.value })}
                />
              </label>

              <div className="field travel-field">
                <span className="field__label" id="travel-days-label">
                  Days
                </span>
                <div className="travel-stepper" role="group" aria-labelledby="travel-days-label">
                  <button
                    type="button"
                    className="btn btn--secondary btn--icon travel-step"
                    onClick={() => setDays(settings.days - 1)}
                    disabled={settings.days <= MIN_TRIP_DAYS}
                    aria-label="One fewer day"
                  >
                    <Minus size={16} aria-hidden />
                  </button>
                  <output className="travel-stepper__value" aria-live="polite">
                    {settings.days}
                    <span>{settings.days === 1 ? "day" : "days"}</span>
                  </output>
                  <button
                    type="button"
                    className="btn btn--secondary btn--icon travel-step"
                    onClick={() => setDays(settings.days + 1)}
                    disabled={settings.days >= MAX_TRIP_DAYS}
                    aria-label="One more day"
                  >
                    <Plus size={16} aria-hidden />
                  </button>
                </div>
                <div className="travel-quick" role="group" aria-label="Quick trip lengths">
                  {[3, 5, 7, 10, 14].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`travel-quick__btn ${settings.days === n ? "is-active" : ""}`}
                      onClick={() => setDays(n)}
                      aria-pressed={settings.days === n}
                    >
                      {n === 3 ? "Weekend" : `${n} days`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field travel-field">
                <span className="field__label" id="travel-weather-label">
                  Weather
                </span>
                <div className="segmented travel-segmented" role="group" aria-labelledby="travel-weather-label">
                  {(["cold", "mild", "warm"] as WeatherMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`segmented__btn ${settings.weather === mode ? "is-active" : ""}`}
                      onClick={() => update({ weather: mode })}
                      aria-pressed={settings.weather === mode}
                    >
                      <WeatherIcon weather={mode} /> {weatherLabel(mode)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field travel-field">
                <span className="field__label" id="travel-occasions-label">
                  Occasions
                </span>
                <div
                  className="segmented travel-segmented travel-segmented--4"
                  role="group"
                  aria-labelledby="travel-occasions-label"
                >
                  {(["casual", "smart", "mixed", "formal"] as TripOccasion[]).map((occasion) => (
                    <button
                      key={occasion}
                      type="button"
                      className={`segmented__btn ${settings.occasions === occasion ? "is-active" : ""}`}
                      onClick={() => update({ occasions: occasion })}
                      aria-pressed={settings.occasions === occasion}
                    >
                      {TRIP_OCCASION_LABELS[occasion]}
                    </button>
                  ))}
                </div>
                <p className="travel-hint">{tripOccasionDescription(settings.occasions, rules)}</p>
              </div>

              <div className="field travel-field travel-field--luggage">
                <span className="field__label" id="travel-luggage-label">
                  Luggage
                </span>
                <div className="travel-luggage" role="group" aria-labelledby="travel-luggage-label">
                  {(["personal", "carry-on", "checked", "unlimited"] as LuggageSize[]).map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={`travel-luggage__btn ${settings.luggage === size ? "is-active" : ""}`}
                      onClick={() => update({ luggage: size })}
                      aria-pressed={settings.luggage === size}
                    >
                      <strong>{LUGGAGE_LABELS[size]}</strong>
                      <span>{size === "unlimited" ? "No limit" : `${LUGGAGE_SPECS[size].capacity} pieces`}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="field travel-field travel-field--rewear">
                <span className="field__label">Re-wear</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.rewear}
                  className={`travel-switch ${settings.rewear ? "is-on" : ""}`}
                  onClick={() => update({ rewear: !settings.rewear })}
                >
                  <span className="travel-switch__track" aria-hidden="true">
                    <span className="travel-switch__thumb" />
                  </span>
                  <span className="travel-switch__text">
                    <strong>{settings.rewear ? "Re-wear pieces across days" : "Fresh pieces every day"}</strong>
                    <small>
                      {settings.rewear
                        ? "Repeat tops, bottoms and layers to pack lighter."
                        : "No top or bottom repeats, so it packs more pieces."}
                    </small>
                  </span>
                </button>
              </div>
            </div>
          </section>

          <div className="travel-summary" aria-label="Trip summary">
            <span className="chip chip--ink">
              {activePlan.stats.plannedLooks} of {activePlan.stats.totalLooks} looks planned
            </span>
            <span className="chip">
              {suitcase.totalPieces} piece{suitcase.totalPieces === 1 ? "" : "s"} · {suitcase.uniqueItems} unique
            </span>
            <span className={`chip ${suitcase.verdict === "over" ? "chip--warn" : ""}`}>
              <Luggage size={13} aria-hidden /> {suitcase.verdictLabel}
            </span>
            <span className="chip">
              <Repeat2 size={13} aria-hidden /> {activePlan.stats.repeatedItems} re-worn
            </span>
          </div>

          {(activePlan.warnings.length > 0 || activePlan.weatherNotes.length > 0) && (
            <section className="travel-notices" aria-label="Warnings and weather fit">
              {activePlan.warnings.map((warning, index) => (
                <div key={`${warning.code}-${index}`} className="notice-card notice-card--warn travel-notice">
                  <div className="notice-card__icon">
                    <TriangleAlert size={18} aria-hidden />
                  </div>
                  <div className="notice-card__body">
                    <p>{warning.message}</p>
                  </div>
                </div>
              ))}
              {activePlan.weatherNotes.length > 0 && (
                <div className="travel-weather-note">
                  <CloudSun size={16} aria-hidden />
                  <div>
                    <strong>Weather fit</strong>
                    <ul>
                      {activePlan.weatherNotes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="travel-section" aria-labelledby="travel-days-title">
            <div className="travel-section__head">
              <h3 id="travel-days-title">Day by day</h3>
              <span className="chip">
                {activePlan.days.length} day{activePlan.days.length === 1 ? "" : "s"} · {activePlan.looks.length} look
                {activePlan.looks.length === 1 ? "" : "s"}
              </span>
            </div>
            <div className="travel-days-grid">
              {activePlan.days.map((day) => (
                <article key={day.day} className="travel-day">
                  <header className="travel-day__head">
                    <div>
                      <p className="travel-day__label">{day.label}</p>
                      <p className="travel-day__date">{day.dateLabel}</p>
                    </div>
                    <span className="badge badge--weather">
                      <WeatherIcon weather={day.weather} size={12} /> {weatherLabel(day.weather)}
                    </span>
                  </header>
                  <div className="travel-day__looks">
                    {day.looks.map((look) => (
                      <TripLookCard key={look.id} look={look} items={items} onOpenItem={onOpenItem} />
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="travel-section" aria-labelledby="travel-packing-title">
            <div className="travel-section__head">
              <h3 id="travel-packing-title">Packing checklist</h3>
              <span className="chip">
                <ClipboardCheck size={13} aria-hidden /> {packedCount} of {activePlan.packingList.length} packed
              </span>
            </div>
            {activePlan.packingList.length === 0 ? (
              <p className="travel-empty">No pieces to pack yet: every look is missing clean items.</p>
            ) : (
              <div className="travel-pack-groups">
                {CATEGORY_ORDER.map((category) => {
                  const rows = activePlan.packingList.filter((row) => row.category === category);
                  if (rows.length === 0) return null;
                  const pieces = rows.reduce((sum, row) => sum + row.quantity, 0);
                  return (
                    <div key={category} className="travel-pack-group">
                      <h4 className="travel-pack-group__title">
                        {CATEGORY_PLURALS[category]} <span>{pieces}</span>
                      </h4>
                      <ul className="travel-pack-list">
                        {rows.map((row) => {
                          const item = itemById(items, row.itemId);
                          const checked = Boolean(checklist[row.itemId]);
                          return (
                            <li key={row.itemId} className={`travel-pack-row ${checked ? "is-packed" : ""}`}>
                              <label className="travel-pack-label" title={row.name}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleCheck(row.itemId)}
                                  aria-label={`${row.name}${row.quantity > 1 ? ` ×${row.quantity}` : ""}`}
                                />
                                <span className="travel-pack-check" aria-hidden="true">
                                  <Check size={14} />
                                </span>
                                <span className="travel-pack-thumb" aria-hidden="true">
                                  {item && <ItemImage item={item} />}
                                </span>
                                <span className="travel-pack-text">
                                  <span className="travel-pack-name">
                                    <span className="travel-pack-name-text">{row.shortName}</span>
                                    {row.quantity > 1 && <span className="travel-pack-qty">×{row.quantity}</span>}
                                  </span>
                                  <span className="travel-pack-why">{row.why}</span>
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="travel-section" aria-labelledby="travel-rewear-title">
            <div className="travel-section__head">
              <h3 id="travel-rewear-title">Re-wear plan</h3>
              <span className="chip">
                <Repeat2 size={13} aria-hidden /> {repeated.length} piece{repeated.length === 1 ? "" : "s"} repeat
              </span>
            </div>
            {repeated.length === 0 ? (
              <p className="travel-empty">Every piece is worn once, so no re-wearing is needed.</p>
            ) : (
              <ul className="travel-rewear-list">
                {repeated.map((entry) => {
                  const item = itemById(items, entry.itemId);
                  return (
                    <li key={entry.itemId} className="travel-rewear-row">
                      <span className="travel-rewear-thumb" aria-hidden="true">
                        {item && <ItemImage item={item} />}
                      </span>
                      <div className="travel-rewear-text">
                        <p className="travel-rewear-name">
                          {entry.shortName} <span>{entry.wears} wears</span>
                        </p>
                        <p className="travel-rewear-note">{entry.note}</p>
                        <div className="travel-day-chips" aria-label={`Worn on days ${entry.days.join(", ")}`}>
                          {entry.days.map((d) => (
                            <span key={d} className="travel-day-chip">
                              Day {d}
                            </span>
                          ))}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {singleWear.length > 0 && (
              <p className="travel-rewear-foot">
                Worn once: {singleWear.map((entry) => entry.shortName).join(", ")}.
              </p>
            )}
          </section>

          <section className="travel-section" aria-labelledby="travel-suitcase-title">
            <div className="travel-section__head">
              <h3 id="travel-suitcase-title">Suitcase summary</h3>
              <span className={`badge ${suitcase.verdict === "over" ? "badge--formal" : "badge--clean"}`}>
                {suitcase.verdict === "over" ? "Over limit" : suitcase.verdict === "tight" ? "Right at limit" : "Fits"}
              </span>
            </div>
            <div className="travel-suitcase">
              <div className="travel-suitcase__total">
                <p className="travel-suitcase__number">
                  {suitcase.totalPieces}
                  <span>
                    {suitcase.luggage === "unlimited" ? "pieces · no limit" : `/ ${suitcase.capacity} pieces`}
                  </span>
                </p>
                <div
                  className="travel-suitcase__bar"
                  role="progressbar"
                  aria-label="Luggage fill"
                  aria-valuemin={0}
                  aria-valuemax={suitcase.luggage === "unlimited" ? Math.max(1, suitcase.totalPieces) : suitcase.capacity}
                  aria-valuenow={suitcase.totalPieces}
                >
                  <span
                    className={suitcase.verdict === "over" ? "is-over" : ""}
                    style={{
                      width: `${
                        suitcase.luggage === "unlimited"
                          ? 12
                          : Math.min(100, Math.round((suitcase.totalPieces / suitcase.capacity) * 100))
                      }%`,
                    }}
                  />
                </div>
                <p className="travel-suitcase__hint">
                  {suitcase.verdictLabel} · {suitcase.uniqueItems} unique piece
                  {suitcase.uniqueItems === 1 ? "" : "s"}
                </p>
              </div>
              <ul className="travel-suitcase__cats">
                {CATEGORY_ORDER.map((category) => {
                  const count = suitcase.byCategory[category];
                  const target = suitcase.targets?.[category];
                  const over = target !== undefined && count > target;
                  return (
                    <li key={category} className={over ? "is-over" : ""}>
                      <span className="travel-suitcase__cat-label">{CATEGORY_PLURALS[category]}</span>
                      <strong>{count}</strong>
                      <em>{target === undefined ? "no cap" : over ? `over target ${target}` : `target ${target}`}</em>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        </div>

        <footer className="travel-modal__foot">
          <p className="travel-foot__summary">
            {settings.days} day{settings.days === 1 ? "" : "s"} · {activePlan.stats.plannedLooks} look
            {activePlan.stats.plannedLooks === 1 ? "" : "s"} · {suitcase.totalPieces} piece
            {suitcase.totalPieces === 1 ? "" : "s"} · {suitcase.verdictLabel}
          </p>
          <div className="travel-actions">
            <button type="button" className="btn btn--secondary" onClick={handleCopy}>
              <Copy size={15} aria-hidden /> Copy checklist
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => onSaveToWeek(activePlan)}
              disabled={activePlan.stats.plannedLooks === 0}
            >
              <CalendarPlus size={15} aria-hidden /> Save to week
            </button>
            <button type="button" className="btn btn--ghost" onClick={handleReset}>
              <RotateCcw size={15} aria-hidden /> Reset
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
