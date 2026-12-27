import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  CircleCheck,
  CloudSun,
  RefreshCw,
  Settings2,
  ShoppingBasket,
  Snowflake,
  Sparkles,
  Sun,
  TriangleAlert,
} from "lucide-react";
import type {
  AiSettings,
  DayInfo,
  DayKey,
  Item,
  LearningEvent,
  LearningProfile,
  Outfit,
  OutfitSlot,
  RuleSet,
  WearRecord,
  WeatherMode,
} from "../types";
import {
  DAY_TYPE_LABEL,
  DAY_TYPE_SHORT,
  dayTypeDescription,
  formatLongDate,
  getSlotsForDay,
  slotLabel,
  weatherDescription,
  weatherLabel,
  type LondonDate,
} from "../lib/date";
import {
  dressModeFor,
  generateOutfits,
  isDressTrouser,
  isFormalShirt,
  isFormalTrouser,
  isSmartCasualBottom,
  isSmartCasualTop,
  isSmartTop,
  isSmartTrouser,
  isTie,
  outfitItemIds,
  outfitShortTitle,
  withReasons,
} from "../lib/outfits";
import { learningEventFromOutfit } from "../lib/learning";
import { itemLabel } from "../data/items";
import { itemContexts } from "./v2";
import { LookCard } from "./LookCard";
import { OutfitCard } from "./OutfitCard";
import { OutfitEditor, type EditorTab } from "./OutfitEditor";
import { WeatherForecastStrip } from "./LiveWeather";
import type { UseLiveWeatherResult } from "../lib/useLiveWeather";
import { formatTemp } from "../lib/weather";

export type TodayRequest =
  | { kind: "apply"; slot: OutfitSlot; outfit: Outfit; nonce: number }
  | {
      kind: "edit";
      slot: OutfitSlot;
      outfit: Outfit | null;
      presetId?: string;
      presetName?: string;
      nonce: number;
    };

function WeatherIcon({ weather, size = 14 }: { weather: WeatherMode; size?: number }) {
  if (weather === "cold") return <Snowflake size={size} aria-hidden />;
  if (weather === "mild") return <CloudSun size={size} aria-hidden />;
  return <Sun size={size} aria-hidden />;
}

export function TodayView({
  items,
  laundry,
  worn,
  weather,
  onWeatherChange,
  liveWeather,
  weatherSource = "live",
  onUseLiveWeather,
  today,
  days,
  selectedDay,
  onSelectDay,
  onWear,
  onSendToLaundry,
  onOpenItem,
  onOpenLaundry,
  onPlanOutfit,
  onGoToWeek,
  onGoToWardrobe,
  onGoToInsights,
  onOpenSettings,
  learning,
  onLearn,
  toast,
  onSavePreset,
  presetRequest,
  onPresetRequestHandled,
  rules,
  aiSettings,
}: {
  items: Item[];
  laundry: string[];
  worn: Record<string, WearRecord>;
  weather: WeatherMode;
  onWeatherChange: (weather: WeatherMode) => void;
  liveWeather?: UseLiveWeatherResult;
  weatherSource?: "live" | "manual";
  onUseLiveWeather?: () => void;
  today: LondonDate;
  days: DayInfo[];
  selectedDay: DayInfo;
  onSelectDay: (day: DayInfo) => void;
  onWear: (outfit: Outfit, dateIso: string) => void;
  onSendToLaundry: (ids: string[]) => void;
  onOpenItem: (item: Item) => void;
  onOpenLaundry: () => void;
  onPlanOutfit: (dayKey: DayKey, slot: OutfitSlot, outfit: Outfit) => void;
  onGoToWeek: () => void;
  onGoToWardrobe: () => void;
  onGoToInsights: () => void;
  onOpenSettings?: () => void;
  learning?: LearningProfile;
  onLearn: (event: LearningEvent) => void;
  toast: (message: string) => void;
  onSavePreset?: (name: string, outfit: Outfit, slot?: OutfitSlot, presetId?: string) => void;
  presetRequest?: TodayRequest | null;
  onPresetRequestHandled?: () => void;
  rules: RuleSet;
  aiSettings?: AiSettings;
}) {
  const dressPack = rules.dressPack;
  const slots = getSlotsForDay(selectedDay.type);
  const slotsKey = slots.join(",");
  const [seeds, setSeeds] = useState<Record<OutfitSlot, number>>({ home: 0, dress: 0, out: 0 });
  const [selectedIds, setSelectedIds] = useState<Partial<Record<OutfitSlot, string>>>({});
  const [customBySlot, setCustomBySlot] = useState<Partial<Record<OutfitSlot, Outfit>>>({});
  const [editor, setEditor] = useState<{
    slot: OutfitSlot;
    initial: Outfit | null;
    presetId?: string;
    presetName?: string;
  } | null>(null);
  const [editorTab, setEditorTab] = useState<EditorTab>("top");
  const [altSlot, setAltSlot] = useState<OutfitSlot>(slots[slots.length - 1]);
  const laundryKey = laundry.join(",");

  useEffect(() => {
    setSelectedIds({});
    setSeeds({ home: 0, dress: 0, out: 0 });
    setCustomBySlot({});
    setEditor(null);
    setEditorTab("top");
    setAltSlot(getSlotsForDay(selectedDay.type)[getSlotsForDay(selectedDay.type).length - 1]);
  }, [selectedDay.key, selectedDay.isoDate]);

  useEffect(() => {
    setSelectedIds({});
    setCustomBySlot({});
  }, [weather, laundryKey, rules]);

  // Presets drawer → Today: apply a preset to a slot card, or open it in the editor.
  useEffect(() => {
    if (!presetRequest) return;
    const targetSlot = slots.includes(presetRequest.slot) ? presetRequest.slot : slots[slots.length - 1];
    if (presetRequest.kind === "apply") {
      const outfit = presetRequest.outfit;
      setCustomBySlot((prev) => ({ ...prev, [targetSlot]: outfit }));
      setSelectedIds((prev) => ({ ...prev, [targetSlot]: undefined }));
      onLearn(learningEventFromOutfit("pick", outfit));
    } else {
      setEditorTab("top");
      setEditor({
        slot: targetSlot,
        initial: presetRequest.outfit,
        presetId: presetRequest.presetId,
        presetName: presetRequest.presetName,
      });
    }
    onPresetRequestHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetRequest?.nonce]);

  const outfitsBySlot = useMemo(() => {
    const result: Partial<Record<OutfitSlot, Outfit[]>> = {};
    for (const slot of slots) {
      result[slot] = generateOutfits({
        items,
        laundry,
        slot,
        dayType: slot === "dress" ? selectedDay.type : "weekend",
        weather,
        worn,
        todayIso: today.isoDate,
        seed: seeds[slot],
        limit: 18,
        learning,
        rules,
      });
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, laundry, selectedDay.type, weather, worn, today.isoDate, seeds, slotsKey, learning, rules]);

  const heroBySlot: Partial<Record<OutfitSlot, Outfit | null>> = {};
  const alternativesBySlot: Partial<Record<OutfitSlot, Outfit[]>> = {};
  for (const slot of slots) {
    const list = outfitsBySlot[slot] ?? [];
    const base = list.find((outfit) => outfit.id === selectedIds[slot]) ?? list[0];
    const suggestion = base ? withReasons(base, items, worn, today.isoDate, rules) : null;
    const custom = customBySlot[slot] ?? null;
    const hero = custom ?? suggestion;
    heroBySlot[slot] = hero;
    if (custom) {
      alternativesBySlot[slot] = list
        .filter((outfit) => outfit.id !== custom.id)
        .slice(0, 4)
        .map((outfit) => withReasons(outfit, items, worn, today.isoDate, rules));
    } else {
      alternativesBySlot[slot] = base ? list.filter((outfit) => outfit.id !== base.id).slice(0, 4) : [];
    }
  }

  const activeAltSlot = slots.includes(altSlot) ? altSlot : slots[slots.length - 1];
  const alternatives = alternativesBySlot[activeAltSlot] ?? [];

  const cleanCount = items.filter((item) => !laundry.includes(item.id)).length;
  const cleanItems = items.filter((item) => !laundry.includes(item.id));
  const laundryDress = dressPack
    ? items.filter((item) => laundry.includes(item.id) && itemContexts(item).includes("dress"))
    : [];
  const laundryCasual = items.filter(
    (item) => laundry.includes(item.id) && !(dressPack && itemContexts(item).includes("dress")),
  );
  const dressLabel = dressPack === "smart" ? "smart-casual" : "uniform";
  const cleanTies = cleanItems.filter(isTie).length;
  const cleanDressTrousers = cleanItems.filter(isDressTrouser).length;
  const cleanFormalTrousers = cleanItems.filter(isFormalTrouser).length;
  const cleanSmartTrousers = cleanItems.filter(isSmartTrouser).length;
  const cleanCollaredShirts = cleanItems.filter(isFormalShirt).length;
  const cleanSmartTops = cleanItems.filter(isSmartTop).length;
  const cleanSmartCasualTops = cleanItems.filter(isSmartCasualTop).length;
  const cleanSmartCasualBottoms = cleanItems.filter(isSmartCasualBottom).length;
  const cleanHomeTops = cleanItems.filter((item) => item.category === "top" && itemContexts(item).includes("home")).length;
  const cleanHomeBottoms = cleanItems.filter((item) => item.category === "bottom" && itemContexts(item).includes("home")).length;
  const cleanOutTops = cleanItems.filter((item) => item.category === "top" && itemContexts(item).includes("out")).length;

  function emptyReasons(slot: OutfitSlot): string[] {
    const reasons: string[] = [];
    if (slot === "home" || slot === "out") {
      const tops = cleanItems.filter((item) => item.category === "top" && itemContexts(item).includes(slot));
      const bottoms = cleanItems.filter((item) => item.category === "bottom" && itemContexts(item).includes(slot));
      if (tops.length === 0) reasons.push(`No clean ${slot} tops.`);
      if (bottoms.length === 0) reasons.push(`No clean ${slot} bottoms.`);
      if (weather === "cold" && !bottoms.some((item) => item.subcategory !== "shorts")) {
        reasons.push("No clean warm bottoms for cold weather.");
      }
    } else if (dressPack === "uniform") {
      const mode = dressModeFor(selectedDay.type, rules);
      if (mode === "formal") {
        if (rules.tiesOnFormalDays && cleanTies === 0) reasons.push("All ties are in laundry.");
        if (cleanFormalTrousers === 0) reasons.push("No clean formal trousers.");
        if (cleanCollaredShirts === 0) reasons.push("No clean formal shirts.");
      } else if (mode === "smart") {
        if (cleanSmartTrousers === 0) reasons.push("No clean smart trousers.");
        if (cleanSmartTops === 0) reasons.push("No clean smart-casual tops.");
      } else {
        if (cleanDressTrousers === 0) reasons.push("No clean dress trousers.");
        if (cleanItems.filter((item) => item.category === "top").length === 0) reasons.push("No clean tops.");
      }
    } else if (dressPack === "smart") {
      if (cleanSmartCasualTops === 0) reasons.push("No clean smart-casual tops.");
      if (cleanSmartCasualBottoms === 0) reasons.push("No clean smart-casual bottoms.");
    } else {
      reasons.push("No dress-code pack is active.");
    }
    if (reasons.length === 0) reasons.push("There aren't enough clean pieces for this slot yet.");
    return reasons;
  }

  function clearCustom(slot: OutfitSlot) {
    setCustomBySlot((prev) => {
      if (!(slot in prev)) return prev;
      const next = { ...prev };
      delete next[slot];
      return next;
    });
  }

  function handleShuffle(slot: OutfitSlot) {
    const hero = heroBySlot[slot] ?? null;
    if (hero) onLearn(learningEventFromOutfit("shuffle", hero));
    clearCustom(slot);
    setSeeds((prev) => ({ ...prev, [slot]: prev[slot] + 1 }));
    setSelectedIds((prev) => ({ ...prev, [slot]: undefined }));
    toast(`Shuffled the ${slotLabel(slot, dressPack).toLowerCase()} look.`);
  }

  function handleUseAlternative(slot: OutfitSlot, outfit: Outfit) {
    onLearn(learningEventFromOutfit("pick", outfit));
    setSelectedIds((prev) => ({ ...prev, [slot]: outfit.id }));
    clearCustom(slot);
    toast(`Loaded that look into the ${slotLabel(slot, dressPack).toLowerCase()} card.`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openEditor(slot: OutfitSlot, initial: Outfit | null, tab: EditorTab = "top") {
    setEditorTab(tab);
    setEditor({ slot, initial });
  }

  function handleEditorApply(slot: OutfitSlot, outfit: Outfit, previous: Outfit | null) {
    setCustomBySlot((prev) => ({ ...prev, [slot]: outfit }));
    setSelectedIds((prev) => ({ ...prev, [slot]: undefined }));
    const previousIds = previous ? outfitItemIds(previous) : [];
    const nextIds = outfitItemIds(outfit);
    const replacedIds = previousIds.filter((id) => !nextIds.includes(id));
    onLearn(learningEventFromOutfit(previous ? "edit" : "pick", outfit, { replacedIds }));
    toast("Your look is on the card.");
    setEditor(null);
  }

  const nextDressIso = days.find((day) => !day.isToday && day.type !== "weekend")?.isoDate;
  const isNextDressDay = selectedDay.isoDate === nextDressIso;
  const nextLabel = dressPack === "uniform" ? "Next school day" : "Next dress-code day";
  const sectionHeading =
    selectedDay.type === "weekend"
      ? "Home, then out."
      : dressPack === "uniform"
        ? "Home, then school."
        : "Home, then smart casual.";

  return (
    <div className="view today-view">
      <header className="view-header">
        <div className="view-header__copy">
          <p className="today-hero__meta">
            <strong>{selectedDay.isToday ? "Today" : isNextDressDay ? nextLabel : "Preview"}</strong>
            <span className="today-hero__meta-dot" aria-hidden="true">
              ·
            </span>
            <span>{formatLongDate(selectedDay.isoDate)}</span>
          </p>
          <h1 className="display-title">
            {DAY_TYPE_LABEL[selectedDay.type]}
            <span className="display-title__dot">.</span>
          </h1>
          <p className="view-header__lede">{dayTypeDescription(selectedDay.type, dressPack)}</p>
          <div className="chip-row">
            <span className="chip">
              <WeatherIcon weather={weather} />{" "}
              {liveWeather?.snapshot
                ? `${formatTemp(liveWeather.snapshot.current.tempC)} · ${liveWeather.snapshot.current.label} · ${weatherLabel(weather)}`
                : `${weatherLabel(weather)} · ${weatherDescription(weather)}`}
            </span>
            <span className="chip">
              <Check size={14} aria-hidden /> {cleanCount} clean pieces
            </span>
            {rules.dressPack && (
              <span className="chip chip--ink">
                {rules.dressPack === "uniform" ? "School uniform pack" : "Smart casual pack"}
              </span>
            )}
          </div>
        </div>
        <div className="view-header__aside">
          <div className="weather-switch" role="group" aria-label="Weather mode">
            {(["cold", "mild", "warm"] as WeatherMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`weather-switch__btn ${weather === mode ? "is-active" : ""}`}
                onClick={() => onWeatherChange(mode)}
                aria-pressed={weather === mode}
              >
                <WeatherIcon weather={mode} size={13} /> {weatherLabel(mode)}
              </button>
            ))}
          </div>
          <span className="weather-switch__hint">
            {weatherSource === "manual"
              ? "Manual override · pick Live to follow the forecast"
              : liveWeather?.snapshot
                ? `Live · ${liveWeather.snapshot.location.label} · ${weatherLabel(weather)} mode`
                : "Loading live weather…"}
          </span>
          {weatherSource === "manual" && onUseLiveWeather && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={onUseLiveWeather}>
              Use live weather
            </button>
          )}
          {liveWeather && !liveWeather.usingGeolocation && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => void liveWeather.useMyLocation()}
              disabled={liveWeather.geoStatus === "requesting"}
              title={liveWeather.geoStatus === "denied" ? "Location permission denied — using London" : "Use your location for live weather"}
            >
              {liveWeather.geoStatus === "requesting" ? "Locating…" : "Use my location"}
            </button>
          )}
        </div>
      </header>

      <div className="day-strip" role="tablist" aria-label="Choose a day">
        {days.map((day) => {
          const active = day.key === selectedDay.key && day.isoDate === selectedDay.isoDate;
          return (
            <button
              key={day.isoDate}
              type="button"
              role="tab"
              aria-selected={active}
              className={`day-pill ${active ? "is-active" : ""} day-pill--${day.type}`}
              onClick={() => onSelectDay(day)}
            >
              <span className="day-pill__day">{day.short}</span>
              <span className="day-pill__date">{day.dateLabel.split(" ").slice(1).join(" ")}</span>
              <span className="day-pill__type">
                <span className="day-pill__dot" aria-hidden />
                {day.isToday ? "Today" : DAY_TYPE_SHORT[day.type]}
              </span>
            </button>
          );
        })}
      </div>

      {liveWeather && (
        <WeatherForecastStrip
          live={liveWeather}
          selectedDate={selectedDay.isoDate}
          onSelectDate={(iso) => {
            const day = days.find((d) => d.isoDate === iso);
            if (day) onSelectDay(day);
          }}
          weatherMode={weather}
          title="Forecast"
        />
      )}

      <div className="section-heading section-heading--looks">
        <h2>{sectionHeading}</h2>
        <p className="section-note">Two looks a day, kept separate.</p>
      </div>

      <div className="look-grid">
        {slots.map((slot) => {
          const outfit = heroBySlot[slot] ?? null;
          const loggedToday = outfit
            ? outfitItemIds(outfit).every((id) => worn[id]?.lastWorn === today.isoDate)
            : false;
          return (
            <LookCard
              key={slot}
              outfit={outfit}
              slot={slot}
              dayType={selectedDay.type}
              items={items}
              weather={weather}
              selectedDay={selectedDay}
              loggedToday={loggedToday}
              emptyReasons={emptyReasons(slot)}
              onWear={(o) => onWear(o, selectedDay.isoDate)}
              onShuffle={() => handleShuffle(slot)}
              onPlan={(o) => onPlanOutfit(selectedDay.key, slot, o)}
              onSendToLaundry={(o) => onSendToLaundry(outfitItemIds(o))}
              onOpenItem={onOpenItem}
              onOpenLaundry={onOpenLaundry}
              onGoToWardrobe={onGoToWardrobe}
              onEdit={() => openEditor(slot, heroBySlot[slot] ?? null, "top")}
              onStyle={() => openEditor(slot, heroBySlot[slot] ?? null, "style")}
              onSavePreset={
                onSavePreset
                  ? () => {
                      const hero = heroBySlot[slot];
                      if (!hero) return;
                      onSavePreset(outfitShortTitle(hero, items).slice(0, 48), hero, slot);
                    }
                  : undefined
              }
              dressPack={dressPack}
              aiSettings={aiSettings}
              toast={toast}
            />
          );
        })}
      </div>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <h2>More clean combinations</h2>
            <p className="section-note">Other ways to wear today&apos;s clean pieces.</p>
          </div>
          <div className="section-heading__actions">
            <div className="slot-toggle" role="group" aria-label="Choose which slot to browse">
              {slots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  className={`slot-toggle__btn ${activeAltSlot === slot ? "is-active" : ""}`}
                  onClick={() => setAltSlot(slot)}
                  aria-pressed={activeAltSlot === slot}
                >
                  {slotLabel(slot, dressPack)}
                </button>
              ))}
            </div>
            <button type="button" className="btn btn--ghost" onClick={() => handleShuffle(activeAltSlot)}>
              <RefreshCw size={15} aria-hidden /> Shuffle all
            </button>
          </div>
        </div>
        {alternatives.length > 0 ? (
          <div className="outfit-grid">
            {alternatives.map((outfit) => (
              <OutfitCard
                key={outfit.id}
                outfit={outfit}
                items={items}
                onUse={(o) => handleUseAlternative(activeAltSlot, o)}
                onOpenItem={onOpenItem}
              />
            ))}
          </div>
        ) : (
          <div className="empty-card">
            <span className="empty-card__icon">
              <Sparkles size={22} aria-hidden />
            </span>
            <h2>No extra {slotLabel(activeAltSlot, dressPack).toLowerCase()} combinations yet.</h2>
            <p className="empty-card__lede">
              There are only a few clean pieces in this pool right now. Wash something or add a piece to open up more looks.
            </p>
          </div>
        )}
      </section>

      <div className="today-lower-grid">
        {laundryDress.length > 0 ? (
          <section className="notice-card notice-card--warn">
            <div className="notice-card__icon">
              <TriangleAlert size={20} aria-hidden />
            </div>
            <div className="notice-card__body">
              <h3>
                {laundryDress.length} {dressLabel} piece{laundryDress.length === 1 ? "" : "s"} in laundry
              </h3>
              <p>
                {laundryDress.map((item) => itemLabel(item)).join(", ")} — hidden from {dressLabel} picks.
                {laundryCasual.length > 0 &&
                  ` ${laundryCasual.length} casual piece${laundryCasual.length === 1 ? "" : "s"} also in laundry.`}
              </p>
            </div>
            <button type="button" className="btn btn--secondary btn--sm" onClick={onOpenLaundry}>
              Open laundry
            </button>
          </section>
        ) : laundryCasual.length > 0 ? (
          <section className="notice-card notice-card--warn">
            <div className="notice-card__icon">
              <TriangleAlert size={20} aria-hidden />
            </div>
            <div className="notice-card__body">
              <h3>
                {dressPack ? "Dress-code pieces clean" : "Everything else clean"} · {laundryCasual.length} casual piece
                {laundryCasual.length === 1 ? "" : "s"} in laundry
              </h3>
              <p>{laundryCasual.map((item) => itemLabel(item)).join(", ")} — hidden from home and out picks.</p>
            </div>
            <button type="button" className="btn btn--secondary btn--sm" onClick={onOpenLaundry}>
              Open laundry
            </button>
          </section>
        ) : (
          <section className="notice-card notice-card--good">
            <div className="notice-card__icon">
              <CircleCheck size={20} aria-hidden />
            </div>
            <div className="notice-card__body">
              <h3>Everything is clean</h3>
              <p>{dressPack ? "Home and dress-code pools are ready." : "Home and out pools are ready."}</p>
            </div>
            <button type="button" className="btn btn--secondary btn--sm" onClick={onGoToWardrobe}>
              View wardrobe
            </button>
          </section>
        )}

        <section className="equation-card">
          <div className="equation-card__head">
            <div>
              {dressPack === "uniform" ? (
                <>
                  <h3>School rotation</h3>
                  <p className="equation-card__sub">Three things keep it running.</p>
                </>
              ) : dressPack === "smart" ? (
                <>
                  <h3>Smart-casual rotation</h3>
                  <p className="equation-card__sub">Three things keep it running.</p>
                </>
              ) : (
                <>
                  <h3>Everyday rotation</h3>
                  <p className="equation-card__sub">Home and out pools, no dress code.</p>
                </>
              )}
            </div>
            <div className="equation-card__actions">
              {onOpenSettings && (
                <button type="button" className="btn btn--ghost btn--sm" onClick={onOpenSettings}>
                  <Settings2 size={14} aria-hidden /> Rules
                </button>
              )}
              <button type="button" className="btn btn--ghost btn--sm" onClick={onGoToInsights}>
                See insights <ArrowRight size={14} aria-hidden />
              </button>
            </div>
          </div>
          {dressPack === "uniform" ? (
            <>
              <div className="equation-grid">
                <div className="equation-stat">
                  <strong>{cleanDressTrousers}</strong>
                  <span>dress trousers</span>
                </div>
                <div className="equation-stat">
                  <strong>{cleanCollaredShirts}</strong>
                  <span>formal shirts</span>
                </div>
                <div className="equation-stat">
                  <strong>{cleanTies}</strong>
                  <span>ties</span>
                </div>
              </div>
              <p className="equation-card__note">
                {rules.tiesOnFormalDays && cleanTies === 0
                  ? "All ties are in laundry — wash one to unlock formal days."
                  : cleanDressTrousers === 0 || cleanCollaredShirts === 0
                    ? "Keep trousers and shirts clean to unlock formal days."
                    : `${cleanDressTrousers} trousers × ${cleanCollaredShirts} shirts × ${cleanTies} ties. Keep them clean to unlock formal days.`}
              </p>
            </>
          ) : dressPack === "smart" ? (
            <>
              <div className="equation-grid">
                <div className="equation-stat">
                  <strong>{cleanSmartCasualTops}</strong>
                  <span>smart tops</span>
                </div>
                <div className="equation-stat">
                  <strong>{cleanSmartCasualBottoms}</strong>
                  <span>smart bottoms</span>
                </div>
                <div className="equation-stat">
                  <strong>{cleanItems.filter((item) => item.smartCasual && item.category === "layer").length}</strong>
                  <span>smart layers</span>
                </div>
              </div>
              <p className="equation-card__note">
                {cleanSmartCasualTops === 0 || cleanSmartCasualBottoms === 0
                  ? "Keep a smart top and bottom clean to unlock smart-casual days."
                  : `${cleanSmartCasualTops} smart tops × ${cleanSmartCasualBottoms} smart bottoms. No ties needed.`}
              </p>
            </>
          ) : (
            <>
              <div className="equation-grid">
                <div className="equation-stat">
                  <strong>{cleanHomeTops}</strong>
                  <span>home tops</span>
                </div>
                <div className="equation-stat">
                  <strong>{cleanHomeBottoms}</strong>
                  <span>home bottoms</span>
                </div>
                <div className="equation-stat">
                  <strong>{cleanOutTops}</strong>
                  <span>out tops</span>
                </div>
              </div>
              <p className="equation-card__note">
                No dress-code pack is active — enable School uniform or Smart casual in Rules &amp; settings for weekday looks.
              </p>
            </>
          )}
        </section>
      </div>

      <div className="today-footer-actions">
        <button type="button" className="btn btn--ghost" onClick={onGoToWeek}>
          Plan the rest of your week <ArrowRight size={15} aria-hidden />
        </button>
      </div>

      {editor && (
        <OutfitEditor
          open
          slot={editor.slot}
          dayType={editor.slot === "dress" ? selectedDay.type : "weekend"}
          initialOutfit={editor.initial}
          initialTab={editorTab}
          items={items}
          laundry={laundry}
          worn={worn}
          weather={weather}
          todayIso={today.isoDate}
          learning={learning}
          rules={rules}
          onClose={() => setEditor(null)}
          onApply={(outfit) => handleEditorApply(editor.slot, outfit, editor.initial)}
          onSavePreset={
            onSavePreset ? (name, outfit, presetId) => onSavePreset(name, outfit, editor.slot, presetId) : undefined
          }
          presetId={editor.presetId}
          initialPresetName={editor.presetName}
        />
      )}
    </div>
  );
}
