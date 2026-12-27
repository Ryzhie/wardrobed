import { useState } from "react";
import {
  CalendarDays,
  Check,
  CircleAlert,
  Luggage,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShoppingBasket,
  SlidersHorizontal,
  Sparkles,
  TriangleAlert,
  WandSparkles,
  X,
} from "lucide-react";
import type {
  DayInfo,
  DayKey,
  Item,
  LearningEvent,
  LearningProfile,
  Outfit,
  OutfitSlot,
  Plan,
  RuleSet,
  WearRecord,
  WeatherMode,
} from "../types";
import { DAY_TYPE_SHORT, getSlotsForDay, slotLabel, slotShort, weatherLabel, type LondonDate } from "../lib/date";
import {
  generateOutfits,
  outfitInner,
  outfitIsValid,
  outfitItemIds,
  outfitItems,
  outfitLayerIds,
  outfitMissingItems,
  outfitShortTitle,
  planWeek,
} from "../lib/outfits";
import { learningEventFromOutfit } from "../lib/learning";
import { itemById, itemLabel } from "../data/items";
import { asV2 } from "./v2";
import { LookMannequin } from "./LookMannequin";
import { OutfitEditor, type EditorTab } from "./OutfitEditor";

function slotTone(slot: OutfitSlot, dayType: DayInfo["type"]): string {
  if (slot === "home") return "home";
  if (slot === "out") return "weekend";
  return dayType === "formal" ? "formal" : "smart";
}

function weekLede(dressPack: RuleSet["dressPack"]): string {
  if (dressPack === "uniform") return "Home + school for the week.";
  if (dressPack === "smart") return "Home + smart casual for the week.";
  return "Home + out for the week.";
}

export function WeekView({
  items,
  laundry,
  worn,
  weather,
  weatherForDate,
  today,
  days,
  plan,
  rules,
  onSetPlan,
  onClearPlan,
  onWear,
  onOpenItem,
  onOpenLaundry,
  learning,
  onLearn,
  toast,
  onOpenTravel,
}: {
  items: Item[];
  laundry: string[];
  worn: Record<string, WearRecord>;
  weather: WeatherMode;
  weatherForDate?: (isoDate: string) => WeatherMode;
  today: LondonDate;
  days: DayInfo[];
  plan: Plan;
  rules: RuleSet;
  onSetPlan: (plan: Plan) => void;
  onClearPlan: () => void;
  onWear: (outfit: Outfit, dateIso: string) => void;
  onOpenItem: (item: Item) => void;
  onOpenLaundry: () => void;
  learning?: LearningProfile;
  onLearn: (event: LearningEvent) => void;
  toast: (message: string) => void;
  onOpenTravel: () => void;
}) {
  const dressPack = rules.dressPack;
  const [planSeed, setPlanSeed] = useState(0);
  const [editor, setEditor] = useState<{ day: DayInfo; slot: OutfitSlot; outfit: Outfit | null } | null>(null);
  const [editorTab, setEditorTab] = useState<EditorTab>("top");

  const slotEntries = days.flatMap((day) =>
    getSlotsForDay(day.type).map((slot) => {
      const outfit = plan[day.key]?.[slot];
      const valid = outfit ? outfitIsValid(outfit, items, laundry, rules) : false;
      const missing = outfit ? outfitMissingItems(outfit, items, laundry) : [];
      return { day, slot, outfit, valid, missing };
    }),
  );

  const plannedValid = slotEntries.filter((entry) => entry.outfit && entry.valid);
  const invalidEntries = slotEntries.filter((entry) => entry.outfit && !entry.valid);
  const uniqueIds = new Set<string>();
  for (const entry of plannedValid) {
    if (entry.outfit) outfitItemIds(entry.outfit).forEach((id) => uniqueIds.add(id));
  }
  const cleanCount = items.filter((item) => !laundry.includes(item.id)).length;
  const hasAnyPlan = slotEntries.some((entry) => Boolean(entry.outfit));
  const totalSlots = slotEntries.length;

  function rotationFromOthers(exceptDay: DayKey, exceptSlot: OutfitSlot): Record<string, number> {
    const rotation: Record<string, number> = {};
    for (const day of days) {
      for (const slot of getSlotsForDay(day.type)) {
        if (day.key === exceptDay && slot === exceptSlot) continue;
        const outfit = plan[day.key]?.[slot];
        if (!outfit) continue;
        for (const id of outfitItemIds(outfit)) {
          rotation[id] = (rotation[id] ?? 0) + 1;
        }
      }
    }
    return rotation;
  }

  function planSlot(day: DayInfo, slot: OutfitSlot, shuffle = false) {
    const current = plan[day.key]?.[slot];
    const rotation = rotationFromOthers(day.key, slot);
    const candidates = generateOutfits({
      items,
      laundry,
      slot,
      dayType: slot === "dress" ? day.type : "weekend",
      weather: weatherForDate?.(day.isoDate) ?? weather,
      worn,
      todayIso: today.isoDate,
      seed:
        planSeed +
        days.findIndex((d) => d.key === day.key) * 11 +
        (slot === "home" ? 0 : 5) +
        (shuffle ? 7 : 0),
      rotation,
      limit: 10,
      learning,
      rules,
    });
    const pick =
      shuffle && current
        ? candidates.find((candidate) => candidate.id !== current.id) ?? candidates[0]
        : candidates[0];
    if (!pick) {
      toast(`No clean ${slotLabel(slot, dressPack).toLowerCase()} look for ${day.long} — check laundry or add a piece.`);
      return;
    }
    onSetPlan({
      ...plan,
      [day.key]: { ...(plan[day.key] ?? {}), [slot]: pick },
    });
    if (shuffle && current) onLearn(learningEventFromOutfit("shuffle", current));
    else onLearn(learningEventFromOutfit("save", pick));
    toast(`${day.long} ${slotLabel(slot, dressPack).toLowerCase()} planned: ${outfitShortTitle(pick, items)}.`);
  }

  function openEditor(day: DayInfo, slot: OutfitSlot, outfit: Outfit | null, tab: EditorTab = "top") {
    setEditorTab(tab);
    setEditor({ day, slot, outfit });
  }

  function handleEditorApply(day: DayInfo, slot: OutfitSlot, outfit: Outfit, previous: Outfit | null) {
    onSetPlan({
      ...plan,
      [day.key]: { ...(plan[day.key] ?? {}), [slot]: outfit },
    });
    const previousIds = previous ? outfitItemIds(previous) : [];
    const nextIds = outfitItemIds(outfit);
    const replacedIds = previousIds.filter((id) => !nextIds.includes(id));
    onLearn(learningEventFromOutfit(previous ? "edit" : "pick", outfit, { replacedIds }));
    toast(`${day.long} ${slotLabel(slot, dressPack).toLowerCase()} look updated.`);
    setEditor(null);
  }

  function autoPlan() {
    const result = planWeek({
      items,
      laundry,
      weather,
      weatherForDate,
      worn,
      todayIso: today.isoDate,
      days,
      seed: planSeed,
      learning,
      rules,
    });
    onSetPlan(result.plan);
    setPlanSeed((value) => value + 1);
    if (result.missing.length > 0) {
      toast(`Planned ${totalSlots - result.missing.length} of ${totalSlots} looks — ${result.missing.length} need clean items.`);
    } else {
      toast(`Week planned — ${totalSlots} looks using clean pieces.`);
    }
  }

  function removeSlot(day: DayInfo, slot: OutfitSlot) {
    const next: Plan = { ...plan };
    const dayPlan = { ...(next[day.key] ?? {}) };
    delete dayPlan[slot];
    if (Object.keys(dayPlan).length === 0) delete next[day.key];
    else next[day.key] = dayPlan;
    onSetPlan(next);
    toast(`Removed ${day.long}'s ${slotLabel(slot, dressPack).toLowerCase()} look.`);
  }

  function handleClear() {
    onClearPlan();
    toast("Week plan cleared.");
  }

  return (
    <div className="view week-view">
      <header className="view-header">
        <div className="view-header__copy">
          <p className="week-hero__meta">
            <strong>The week ahead</strong>
            <span aria-hidden="true">·</span>
            <span>
              {days[0].dateLabel} – {days[days.length - 1].dateLabel}
            </span>
          </p>
          <h1 className="display-title">
            {totalSlots} looks, sorted<span className="display-title__dot">.</span>
          </h1>
          <p className="view-header__lede">{weekLede(dressPack)}</p>
          <div className="chip-row">
            <span className="chip chip--ink">{plannedValid.length} of {totalSlots} looks planned</span>
            <span className="chip">{uniqueIds.size} unique pieces used</span>
            <span className="chip">{cleanCount} clean pieces available</span>
            {invalidEntries.length > 0 && (
              <span className="chip chip--warn">
                <TriangleAlert size={13} aria-hidden /> {invalidEntries.length} need re-planning
              </span>
            )}
          </div>
        </div>
        <div className="view-header__aside view-header__aside--row">
          <button type="button" className="btn btn--secondary" onClick={onOpenTravel}>
            <Luggage size={16} aria-hidden /> Travel capsule
          </button>
          <button type="button" className="btn btn--primary" onClick={autoPlan}>
            <WandSparkles size={17} aria-hidden /> Plan my week
          </button>
          {hasAnyPlan && (
            <button type="button" className="btn btn--secondary" onClick={handleClear}>
              <RotateCcw size={15} aria-hidden /> Clear
            </button>
          )}
        </div>
      </header>

      {invalidEntries.length > 0 && (
        <section className="notice-card notice-card--warn">
          <div className="notice-card__icon">
            <CircleAlert size={20} aria-hidden />
          </div>
          <div className="notice-card__body">
            <h3>
              Plan check: {invalidEntries.length} planned look{invalidEntries.length === 1 ? "" : "s"} need re-planning
            </h3>
            <p>
              {invalidEntries
                .map(
                  (entry) =>
                    `${entry.day.short} ${slotShort(entry.slot, dressPack)}: ${
                      entry.missing.length > 0
                        ? entry.missing.map((id) => itemById(items, id)?.shortName ?? "removed item").join(", ")
                        : "pick no longer valid"
                    }`,
                )
                .join(" · ")}
            </p>
          </div>
          <button type="button" className="btn btn--secondary btn--sm" onClick={onOpenLaundry}>
            <ShoppingBasket size={15} aria-hidden /> Open laundry
          </button>
        </section>
      )}

      <div className="week-grid">
        {days.map((day) => {
          const daySlots = getSlotsForDay(day.type);
          const dayEntries = slotEntries.filter((entry) => entry.day.isoDate === day.isoDate);
          const dayInvalid = dayEntries.some((entry) => entry.outfit && !entry.valid);
          return (
            <article
              key={day.isoDate}
              className={`week-card ${day.isToday ? "week-card--today" : ""} ${dayInvalid ? "week-card--invalid" : ""}`}
            >
              <header className="week-card__head">
                <div>
                  <p className="week-card__day">
                    {day.long}
                    {day.isToday && <span className="week-card__today">Today</span>}
                  </p>
                  <p className="week-card__date">{day.dateLabel}</p>
                </div>
                <span className={`badge badge--${day.type === "formal" ? "formal" : day.type === "smart" ? "smart" : "weekend"}`}>
                  {DAY_TYPE_SHORT[day.type]}
                </span>
              </header>

              <div className="week-slots">
                {daySlots.map((slot) => {
                  const entry = dayEntries.find((item) => item.slot === slot);
                  const outfit = entry?.outfit;
                  const valid = entry?.valid ?? false;
                  const missing = entry?.missing ?? [];
                  return (
                    <section key={slot} className={`week-slot week-slot--${slot}`}>
                      <div className="week-slot__head">
                        <span className={`badge badge--${slotTone(slot, day.type)}`}>{slotLabel(slot, dressPack)}</span>
                        {outfit && (
                          <div className="week-slot__head-tools">
                            <span className="score-pill">
                              <Sparkles size={12} aria-hidden /> {outfit.score}%
                            </span>
                            <button
                              type="button"
                              className="btn btn--icon btn--sm"
                              onClick={() => openEditor(day, slot, outfit, "style")}
                              title="Style this look"
                              aria-label="Style this look"
                            >
                              <SlidersHorizontal size={15} aria-hidden />
                            </button>
                          </div>
                        )}
                      </div>

                      {outfit ? (
                        <>
                          <div className="week-slot__main">
                            <div className="week-slot__thumb">
                              <LookMannequin
                                outfit={outfit}
                                items={items}
                                size="compact"
                                loading="lazy"
                                onOpenItem={onOpenItem}
                              />
                            </div>
                            <div className="week-slot__body">
                              <h3>
                                {outfitShortTitle(outfit, items)}
                                {outfitItems(outfit, items).some((item) => asV2(item).neglected) && (
                                  <span className="badge badge--neglected">Neglected</span>
                                )}
                              </h3>
                              <p className="week-card__extras">
                                {[
                                  ...[...outfitLayerIds(outfit), outfit.accessoryId]
                                    .map((id) => itemById(items, id))
                                    .filter((item): item is Item => Boolean(item))
                                    .map((item) => itemLabel(item)),
                                  ...(outfitInner(outfit) ? [outfitInner(outfit) === "vest" ? "Vest" : "Thermal"] : []),
                                ].join(" · ") || `${weatherLabel(weather)} weather`}
                              </p>
                            </div>
                          </div>

                          {!valid ? (
                            <div className="week-card__conflict">
                              {missing.length > 0 ? (
                                <p>
                                  <TriangleAlert size={14} aria-hidden /> Needs clean:{" "}
                                  {missing.map((id) => itemById(items, id)?.shortName ?? "removed item").join(", ")}
                                </p>
                              ) : (
                                <p>
                                  <TriangleAlert size={14} aria-hidden /> This pick no longer matches the active
                                  rules.
                                </p>
                              )}
                              <button
                                type="button"
                                className="btn btn--primary btn--sm btn--full"
                                onClick={() => planSlot(day, slot)}
                              >
                                <RefreshCw size={14} aria-hidden /> Re-plan this look
                              </button>
                            </div>
                          ) : (
                            <div className="week-card__actions">
                              <button
                                type="button"
                                className="btn btn--primary btn--sm"
                                onClick={() => onWear(outfit, day.isoDate)}
                              >
                                <Check size={14} aria-hidden /> Wear
                              </button>
                              <button
                                type="button"
                                className="btn btn--secondary btn--sm"
                                onClick={() => planSlot(day, slot, true)}
                              >
                                <RefreshCw size={14} aria-hidden /> Shuffle
                              </button>
                              <button
                                type="button"
                                className="btn btn--secondary btn--sm"
                                onClick={() => openEditor(day, slot, outfit, "top")}
                              >
                                <Pencil size={14} aria-hidden /> Edit
                              </button>
                              <button
                                type="button"
                                className="btn btn--icon btn--sm"
                                onClick={() => removeSlot(day, slot)}
                                aria-label={`Remove ${day.long}'s ${slotLabel(slot, dressPack).toLowerCase()} look`}
                                title="Remove this look"
                              >
                                <X size={15} aria-hidden />
                              </button>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="week-slot__empty">
                          <span className="week-slot__empty-stage" aria-hidden="true">
                            <CalendarDays size={20} />
                          </span>
                          <div className="week-slot__empty-copy">
                            <button
                              type="button"
                              className="btn btn--secondary btn--sm btn--full"
                              onClick={() => planSlot(day, slot)}
                            >
                              <WandSparkles size={14} aria-hidden /> Plan {slotShort(slot, dressPack).toLowerCase()}
                            </button>
                            <button
                              type="button"
                              className="btn btn--secondary btn--sm btn--full"
                              onClick={() => openEditor(day, slot, null, "top")}
                            >
                              <Pencil size={14} aria-hidden /> Pick your own
                            </button>
                          </div>
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>

      <p className="week-footnote">
        <TriangleAlert size={14} aria-hidden />
        Plans only use clean pieces.
      </p>

      {editor && (
        <OutfitEditor
          open
          slot={editor.slot}
          dayType={editor.slot === "dress" ? editor.day.type : "weekend"}
          initialOutfit={editor.outfit}
          initialTab={editorTab}
          items={items}
          laundry={laundry}
          worn={worn}
          weather={weatherForDate?.(editor.day.isoDate) ?? weather}
          todayIso={today.isoDate}
          learning={learning}
          rules={rules}
          onClose={() => setEditor(null)}
          onApply={(outfit) => handleEditorApply(editor.day, editor.slot, outfit, editor.outfit)}
        />
      )}
    </div>
  );
}
