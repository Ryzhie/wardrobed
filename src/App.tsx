import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  CalendarDays,
  Check,
  CloudSun,
  Lightbulb,
  Luggage,
  Settings2,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  Snowflake,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import type {
  AiSettings,
  DayInfo,
  DayKey,
  DayPlan,
  DayType,
  Item,
  LearningEvent,
  Outfit,
  OutfitSlot,
  PersistedState,
  Plan,
  Preset,
  RuleId,
  TripSettings,
  WeatherMode,
  WishlistItem,
} from "./types";
import { BASE_ITEMS, itemById, itemLabel } from "./data/items";
import {
  DAY_LONG,
  dayKeyForIso,
  defaultWeatherForMonth,
  getLondonToday,
  getSlotsForDay,
  getUpcomingDays,
  slotLabel,
  slotShort,
  weatherLabel,
} from "./lib/date";
import {
  buildInsights,
  comboCountForItem,
  outfitIsValid,
  outfitItemIds,
  outfitShortTitle,
  presetFromOutfit,
  presetToOutfit,
} from "./lib/outfits";
import { defaultPacks, resolveRules, setPackSchedule, togglePackRule, updatePack } from "./lib/packs";
import { readSharedLookParam } from "./lib/share";
import { defaultTripSettings, normalizeTripSettings, type TripPlan } from "./lib/packing";
import { analyzeGaps, defaultWishlistName, wishlistItemToItem, type WishlistDraft } from "./lib/gaps";
import { loadState, saveState } from "./lib/storage";
import { applyLearningEvent, learningEventFromOutfit } from "./lib/learning";
import { clearAiSettings, defaultAiSettings, hasAiKey, loadAiSettings, saveAiSettings } from "./lib/settings";
import { deriveV2, itemContexts } from "./components/v2";
import { TodayView, type TodayRequest } from "./components/TodayView";
import { WardrobeView, type WardrobePreset } from "./components/WardrobeView";
import { WeekView } from "./components/WeekView";
import { InsightsView } from "./components/InsightsView";
import { ItemModal } from "./components/ItemModal";
import { AddItemModal } from "./components/AddItemModal";
import { LaundryDrawer } from "./components/LaundryDrawer";
import { PresetsDrawer } from "./components/PresetsDrawer";
import { WishlistDrawer } from "./components/WishlistDrawer";
import { TravelPlanner } from "./components/TravelPlanner";
import { SharedLookView } from "./components/SharedLookView";
import { SettingsPanel } from "./components/SettingsPanel";
import { ItemImage } from "./components/ItemImage";
import { GlassSurface } from "./components/GlassSurface";
import { WeatherBadge } from "./components/LiveWeather";
import { useLiveWeather } from "./lib/useLiveWeather";
import { weatherModeForDate } from "./lib/weather";
import "./glass.css";

type Tab = "today" | "wardrobe" | "week" | "insights";

const NAV_ITEMS: Array<{ id: Tab; label: string; icon: typeof Sparkles }> = [
  { id: "today", label: "Today", icon: Sparkles },
  { id: "wardrobe", label: "Wardrobe", icon: Shirt },
  { id: "week", label: "Week", icon: CalendarDays },
  { id: "insights", label: "Insights", icon: Lightbulb },
];

function WeatherIcon({ weather, size = 14 }: { weather: WeatherMode; size?: number }) {
  if (weather === "cold") return <Snowflake size={size} aria-hidden />;
  if (weather === "mild") return <CloudSun size={size} aria-hidden />;
  return <Sun size={size} aria-hidden />;
}

function useIsMobileNav() {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 1020px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(max-width: 1020px)");
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return isMobile;
}

function dailySlotsLabel(dressPack: "uniform" | "smart" | null): string {
  if (dressPack === "uniform") return "Two looks a day: home + school/out";
  if (dressPack === "smart") return "Two looks a day: home + smart casual/out";
  return "Two looks a day: home + out";
}

function WardrobedApp() {
  const isMobileNav = useIsMobileNav();
  const today = useMemo(() => getLondonToday(), []);
  const [state, setState] = useState<PersistedState>(() =>
    loadState(defaultWeatherForMonth(today.month)),
  );
  const rules = useMemo(() => resolveRules(state.packs), [state.packs]);
  const days = useMemo(() => getUpcomingDays(7, today, rules.schedule), [today, rules.schedule]);
  const todayInfo = days[0];

  const [tab, setTab] = useState<Tab>("today");
  const [selectedDay, setSelectedDay] = useState<DayInfo>(() => todayInfo);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [laundryOpen, setLaundryOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [presetRequest, setPresetRequest] = useState<TodayRequest | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [travelOpen, setTravelOpen] = useState(false);
  const [wishlistDraft, setWishlistDraft] = useState<WishlistDraft | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [wardrobePreset, setWardrobePreset] = useState<WardrobePreset | undefined>(undefined);
  const [aiSettings, setAiSettings] = useState<AiSettings>(() => loadAiSettings());
  const toastTimer = useRef<number | null>(null);
  const live = useLiveWeather();

  useEffect(() => {
    saveState(state);
  }, [state]);

  // Keep the selected day in sync when the weekday schedule changes.
  useEffect(() => {
    const match = days.find((d) => d.isoDate === selectedDay.isoDate);
    if (match && (match.type !== selectedDay.type || match.isToday !== selectedDay.isToday)) {
      setSelectedDay(match);
    }
  }, [days, selectedDay.isoDate, selectedDay.type, selectedDay.isToday]);

  // Keep the liquid-glass refraction in sync with navigation and content changes.
  useEffect(() => {
    const w = window as unknown as { Container?: { recapturePageSnapshot?: () => void } };
    if (!w.Container?.recapturePageSnapshot) return;
    const id = window.setTimeout(() => {
      try {
        w.Container?.recapturePageSnapshot?.();
      } catch {
        /* ignore */
      }
    }, 1200);
    return () => window.clearTimeout(id);
  }, [tab, selectedDay.isoDate, state.weatherSource, state.weather]);

  useEffect(() => {
    setState((prev) => {
      const next = { lat: live.location.lat, lon: live.location.lon, label: live.location.label };
      if (prev.location && prev.location.lat === next.lat && prev.location.lon === next.lon && prev.location.label === next.label) return prev;
      return { ...prev, location: next };
    });
  }, [live.location.lat, live.location.lon, live.location.label]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const items = useMemo(() => [...BASE_ITEMS, ...state.addedItems], [state.addedItems]);
  const selectedItem = selectedItemId ? itemById(items, selectedItemId) : undefined;
  const liveMode = weatherModeForDate(live.snapshot, selectedDay.isoDate, state.weather);
  const outfitWeather = state.weatherSource === "manual" ? state.weather : liveMode;
  const insights = useMemo(
    () => (tab === "insights" ? buildInsights(items, state.laundry, state.worn, outfitWeather, rules) : null),
    [tab, items, state.laundry, state.worn, outfitWeather, rules],
  );
  const gapAnalysis = useMemo(
    () =>
      tab === "insights"
        ? analyzeGaps(items, state.laundry, state.worn, outfitWeather, today.isoDate, state.learning, rules)
        : null,
    [tab, items, state.laundry, state.worn, outfitWeather, today.isoDate, state.learning, rules],
  );
  const wishlist = state.wishlist ?? [];
  const tripSettings = state.trips?.lastTrip ?? defaultTripSettings();
  const tripChecklist = state.trips?.checklist ?? {};
  const tripPackedCount = Object.values(tripChecklist).filter(Boolean).length;
  const v2 = useMemo(() => deriveV2(items), [items]);
  const v2Physical = v2.physicalPieces;
  const v2Ties = v2.tiesSplit;
  const presets = state.presets ?? [];
  const packs = state.packs ?? defaultPacks();
  const laundryItems = items.filter((item) => state.laundry.includes(item.id));
  const laundryDressCount = laundryItems.filter((item) => itemContexts(item).includes("dress")).length;
  const laundryCasualCount = laundryItems.length - laundryDressCount;
  const plannedCount = days.reduce((total, day) => {
    const dayPlan = state.plan[day.key];
    if (!dayPlan) return total;
    return (
      total +
      getSlotsForDay(day.type).filter((slot) => {
        const outfit = dayPlan[slot];
        return outfit ? outfitIsValid(outfit, items, state.laundry, rules) : false;
      }).length
    );
  }, 0);

  function showToast(message: string) {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToastMessage(message);
    toastTimer.current = window.setTimeout(() => setToastMessage(null), 3400);
  }

  function toggleLaundry(id: string) {
    const item = itemById(items, id);
    const isIn = state.laundry.includes(id);
    setState((prev) => ({
      ...prev,
      laundry: isIn ? prev.laundry.filter((x) => x !== id) : [...prev.laundry, id],
    }));
    showToast(
      isIn
        ? `${item ? itemLabel(item) : "Piece"} is clean again — back in outfit picks.`
        : `${item ? itemLabel(item) : "Piece"} added to laundry — hidden from outfit picks.`,
    );
  }

  function markAllClean() {
    setState((prev) => ({ ...prev, laundry: [] }));
    showToast("Laundry basket cleared — everything is back in rotation.");
  }

  function logWear(outfit: Outfit, dateIso: string) {
    const ids = outfitItemIds(outfit);
    setState((prev) => {
      const worn = { ...prev.worn };
      for (const id of ids) {
        const current = worn[id] ?? { count: 0, lastWorn: null };
        worn[id] = { count: current.count + 1, lastWorn: dateIso };
      }
      const next = {
        ...prev,
        worn,
        history: [{ date: dateIso, day: dayKeyForIso(dateIso), outfit }, ...prev.history].slice(0, 60),
      };
      return applyLearningEvent(next, learningEventFromOutfit("wear", outfit), items);
    });
    const title = outfitShortTitle(outfit, items);
    const slot = slotLabel(outfit.slot, rules.dressPack).toLowerCase();
    if (dateIso === today.isoDate) {
      showToast(`Logged today's ${slot} look — ${ids.length} pieces marked worn. ${title}.`);
    } else {
      showToast(`Logged ${slot} look (${title}) for ${DAY_LONG[dayKeyForIso(dateIso)]}.`);
    }
  }

  function logSingleWear(id: string) {
    const item = itemById(items, id);
    setState((prev) => {
      const current = prev.worn[id] ?? { count: 0, lastWorn: null };
      return {
        ...prev,
        worn: { ...prev.worn, [id]: { count: current.count + 1, lastWorn: today.isoDate } },
      };
    });
    showToast(`Logged a wear for ${item ? itemLabel(item) : "this piece"}.`);
  }

  function sendToLaundry(ids: string[]) {
    setState((prev) => ({
      ...prev,
      laundry: Array.from(new Set([...prev.laundry, ...ids])),
    }));
    showToast(`Sent ${ids.length} pieces to laundry — hidden until marked clean.`);
  }

  function toggleFavorite(id: string) {
    setState((prev) => {
      const isFavorite = prev.favorites.includes(id);
      const next = {
        ...prev,
        favorites: isFavorite ? prev.favorites.filter((x) => x !== id) : [...prev.favorites, id],
      };
      if (isFavorite) return next;
      return applyLearningEvent(next, { kind: "favorite", itemId: id }, items);
    });
  }

  function setWeather(weather: WeatherMode) {
    setState((prev) => ({ ...prev, weather, weatherSource: "manual" }));
  }

  function planOutfit(dayKey: DayKey, slot: OutfitSlot, outfit: Outfit) {
    setState((prev) => {
      const next = {
        ...prev,
        plan: {
          ...prev.plan,
          [dayKey]: { ...(prev.plan[dayKey] ?? {}), [slot]: outfit },
        },
      };
      return applyLearningEvent(next, learningEventFromOutfit("save", outfit), items);
    });
    showToast(`Saved ${slotLabel(slot, rules.dressPack).toLowerCase()} look to ${DAY_LONG[dayKey]} in your week.`);
  }

  function weatherForIso(iso: string): WeatherMode {
    return state.weatherSource === "manual" ? state.weather : weatherModeForDate(live.snapshot, iso, state.weather);
  }

  function savePreset(name: string, outfit: Outfit, slot?: OutfitSlot, presetId?: string) {
    const cleanName = (name.trim() || "My preset").slice(0, 48);
    setState((prev) => {
      const list = prev.presets ?? [];
      if (presetId && list.some((p) => p.id === presetId)) {
        return {
          ...prev,
          presets: list.map((p) =>
            p.id === presetId
              ? { ...presetFromOutfit(cleanName, outfit, slot ?? p.slot), id: p.id, createdAt: p.createdAt }
              : p,
          ),
        };
      }
      return { ...prev, presets: [...list, presetFromOutfit(cleanName, outfit, slot)] };
    });
    showToast(
      presetId
        ? `Preset “${cleanName}” updated.`
        : `Preset “${cleanName}” saved — open Presets to use it.`,
    );
  }

  function deletePreset(id: string) {
    const preset = presets.find((p) => p.id === id);
    setState((prev) => ({ ...prev, presets: (prev.presets ?? []).filter((p) => p.id !== id) }));
    showToast(preset ? `Preset “${preset.name}” deleted.` : "Preset deleted.");
  }

  function duplicatePreset(id: string) {
    const source = presets.find((p) => p.id === id);
    if (!source) return;
    const copy: Preset = {
      ...source,
      id: `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name: `${source.name} copy`.slice(0, 48),
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({ ...prev, presets: [...(prev.presets ?? []), copy] }));
    showToast(`Preset “${copy.name}” created.`);
  }

  function applyPresetToToday(preset: Preset, slot: OutfitSlot) {
    const dayType: DayType = slot === "dress" ? selectedDay.type : "weekend";
    const result = presetToOutfit(preset, items, {
      slot,
      dayType,
      weather: outfitWeather,
      laundry: state.laundry,
      worn: state.worn,
      todayIso: selectedDay.isoDate,
      learning: state.learning,
      rules,
    });
    if (!result.outfit) {
      showToast(result.errors[0] ?? "Couldn't apply that preset.");
      return;
    }
    setPresetRequest({ kind: "apply", slot, outfit: result.outfit, nonce: Date.now() });
    setPresetsOpen(false);
    setTab("today");
    showToast(`“${preset.name}” is on the ${slotShort(slot, rules.dressPack).toLowerCase()} look card.`);
  }

  function addPresetToWeek(preset: Preset) {
    const preferred: OutfitSlot = preset.slot ?? "home";
    let day: DayInfo | undefined;
    let slot: OutfitSlot | undefined;
    let outfit: Outfit | undefined;
    let lastError: string | undefined;
    const orderedDays = [...days].sort(
      (a, b) => Number(getSlotsForDay(b.type).includes(preferred)) - Number(getSlotsForDay(a.type).includes(preferred)),
    );
    for (const candidateDay of orderedDays) {
      const daySlots = getSlotsForDay(candidateDay.type);
      const orderedSlots = [...daySlots].sort((a, b) => Number(b === preferred) - Number(a === preferred));
      for (const candidateSlot of orderedSlots) {
        const dayType: DayType = candidateSlot === "dress" ? candidateDay.type : "weekend";
        const result = presetToOutfit(preset, items, {
          slot: candidateSlot,
          dayType,
          weather: weatherForIso(candidateDay.isoDate),
          laundry: state.laundry,
          worn: state.worn,
          todayIso: candidateDay.isoDate,
          learning: state.learning,
          rules,
        });
        if (result.outfit) {
          day = candidateDay;
          slot = candidateSlot;
          outfit = result.outfit;
          break;
        }
        lastError = result.errors[0] ?? lastError;
      }
      if (outfit) break;
    }
    if (!day || !slot || !outfit) {
      showToast(lastError ?? "Couldn't add that preset to the week.");
      return;
    }
    setState((prev) => {
      const next = {
        ...prev,
        plan: { ...prev.plan, [day.key]: { ...(prev.plan[day.key] ?? {}), [slot]: outfit } },
      };
      return applyLearningEvent(next, learningEventFromOutfit("save", outfit), items);
    });
    setPresetsOpen(false);
    showToast(`“${preset.name}” added to ${day.short} · ${slotShort(slot, rules.dressPack).toLowerCase()}.`);
  }

  function editPreset(preset: Preset) {
    const preferred: OutfitSlot = preset.slot ?? "home";
    const day = days.find((d) => getSlotsForDay(d.type).includes(preferred)) ?? selectedDay;
    const daySlots = getSlotsForDay(day.type);
    const slot = daySlots.includes(preferred) ? preferred : daySlots[daySlots.length - 1];
    const dayType: DayType = slot === "dress" ? day.type : "weekend";
    const result = presetToOutfit(preset, items, {
      slot,
      dayType,
      weather: weatherForIso(day.isoDate),
      laundry: state.laundry,
      worn: state.worn,
      todayIso: day.isoDate,
      learning: state.learning,
      rules,
    });
    if (!result.outfit) {
      showToast(result.errors[0] ?? "Couldn't open that preset.");
      return;
    }
    if (day.key !== selectedDay.key || day.isoDate !== selectedDay.isoDate) setSelectedDay(day);
    setPresetRequest({
      kind: "edit",
      slot,
      outfit: result.outfit,
      presetId: preset.id,
      presetName: preset.name,
      nonce: Date.now(),
    });
    setPresetsOpen(false);
    setTab("today");
    showToast(`Editing “${preset.name}” — tweak it, then update the preset.`);
  }

  function newPreset() {
    setPresetsOpen(false);
    setTab("today");
    setPresetRequest({ kind: "edit", slot: "home", outfit: null, nonce: Date.now() });
    showToast("Build a look, name it and save it as a preset.");
  }

  function learn(event: LearningEvent) {
    setState((prev) => applyLearningEvent(prev, event, items));
  }

  function setPlan(plan: Plan) {
    setState((prev) => ({ ...prev, plan }));
  }

  function clearPlan() {
    setState((prev) => ({ ...prev, plan: {} }));
  }

  function addItem(item: Item) {
    setState((prev) => ({ ...prev, addedItems: [...prev.addedItems, item] }));
    setAddOpen(false);
    setTab("wardrobe");
    setWardrobePreset({ dress: "all", category: "all", nonce: Date.now() });
    showToast(`Added ${item.name} to your wardrobe.`);
  }

  function deleteCustomItem(id: string) {
    const item = itemById(items, id);
    setState((prev) => {
      const plan: Plan = {};
      for (const [key, dayPlan] of Object.entries(prev.plan) as Array<[DayKey, DayPlan | undefined]>) {
        if (!dayPlan) continue;
        const nextDay: DayPlan = {};
        for (const [slot, outfit] of Object.entries(dayPlan) as Array<[OutfitSlot, Outfit | undefined]>) {
          if (outfit && !outfitItemIds(outfit).includes(id)) nextDay[slot] = outfit;
        }
        if (Object.keys(nextDay).length > 0) plan[key] = nextDay;
      }
      const worn = { ...prev.worn };
      delete worn[id];
      return {
        ...prev,
        addedItems: prev.addedItems.filter((x) => x.id !== id),
        laundry: prev.laundry.filter((x) => x !== id),
        favorites: prev.favorites.filter((x) => x !== id),
        worn,
        plan,
      };
    });
    setSelectedItemId(null);
    showToast(`Removed ${item ? item.name : "item"} from your wardrobe.`);
  }

  function openItem(item: Item) {
    setSelectedItemId(item.id);
  }

  function openWishlist(draft?: WishlistDraft) {
    setWishlistDraft(draft ?? null);
    setWishlistOpen(true);
  }

  function closeWishlist() {
    setWishlistOpen(false);
    setWishlistDraft(null);
  }

  function newCustomId(): string {
    return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  function saveWishlist(draft: WishlistDraft) {
    const name = (draft.name.trim() || defaultWishlistName(draft)).slice(0, 80);
    const entry: WishlistItem = {
      id: `wish-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      category: draft.category,
      subcategory: draft.subcategory,
      color: draft.color,
      warmth: draft.warmth,
      contexts: [...draft.contexts],
      ...(draft.uniform !== undefined ? { uniform: [...draft.uniform] } : {}),
      ...(draft.smartCasual !== undefined ? { smartCasual: draft.smartCasual } : {}),
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({ ...prev, wishlist: [...(prev.wishlist ?? []), entry] }));
    showToast(`Saved “${entry.name}” to your wishlist.`);
  }

  function removeWishlist(id: string) {
    const entry = wishlist.find((w) => w.id === id);
    setState((prev) => ({ ...prev, wishlist: (prev.wishlist ?? []).filter((w) => w.id !== id) }));
    showToast(entry ? `Removed “${entry.name}” from your wishlist.` : "Removed from your wishlist.");
  }

  function convertWishlist(entry: WishlistItem) {
    const item = wishlistItemToItem(entry, newCustomId());
    setState((prev) => ({
      ...prev,
      addedItems: [...prev.addedItems, item],
      wishlist: (prev.wishlist ?? []).filter((w) => w.id !== entry.id),
    }));
    closeWishlist();
    setTab("wardrobe");
    setWardrobePreset({ dress: "all", category: "all", nonce: Date.now() });
    showToast(`Added ${item.name} to your wardrobe.`);
  }

  function addDraftToWardrobe(draft: WishlistDraft) {
    const name = (draft.name.trim() || defaultWishlistName(draft)).slice(0, 80);
    const item = wishlistItemToItem(
      {
        id: "draft",
        name,
        category: draft.category,
        subcategory: draft.subcategory,
        color: draft.color,
        warmth: draft.warmth,
        contexts: draft.contexts,
        uniform: draft.uniform,
        smartCasual: draft.smartCasual,
        createdAt: new Date().toISOString(),
      },
      newCustomId(),
    );
    setState((prev) => ({ ...prev, addedItems: [...prev.addedItems, item] }));
    closeWishlist();
    setTab("wardrobe");
    setWardrobePreset({ dress: "all", category: "all", nonce: Date.now() });
    showToast(`Added ${item.name} to your wardrobe.`);
  }

  function openWardrobePreset(preset: WardrobePreset) {
    setWardrobePreset(preset);
    setTab("wardrobe");
  }

  function setTripSettings(next: TripSettings) {
    setState((prev) => ({
      ...prev,
      trips: { lastTrip: normalizeTripSettings(next), checklist: prev.trips?.checklist ?? {} },
    }));
  }

  function setTripChecklist(next: Record<string, boolean>) {
    setState((prev) => ({
      ...prev,
      trips: { lastTrip: prev.trips?.lastTrip ?? defaultTripSettings(), checklist: next },
    }));
  }

  function saveTripToWeek(plan: TripPlan) {
    const nextPlan: Plan = { ...state.plan };
    let saved = 0;
    plan.days.forEach((tripDay, index) => {
      const day = days[index];
      if (!day) return;
      const slots = getSlotsForDay(day.type);
      const preferred = slots.filter((slot) => slot !== "home");
      const dayPlan: DayPlan = { ...(nextPlan[day.key] ?? {}) };
      const looks = tripDay.looks
        .filter((look): look is typeof look & { outfit: Outfit } => Boolean(look.outfit))
        .sort((a, b) => (a.outfit.slot === "dress" ? 0 : 1) - (b.outfit.slot === "dress" ? 0 : 1));
      for (const look of looks) {
        let target: OutfitSlot | undefined = preferred.find((slot) => slot === look.outfit.slot && !dayPlan[slot]);
        if (!target) target = preferred.find((slot) => !dayPlan[slot]);
        if (!target) target = slots.find((slot) => !dayPlan[slot]);
        if (!target) continue;
        dayPlan[target] = look.outfit;
        saved++;
      }
      if (Object.keys(dayPlan).length > 0) nextPlan[day.key] = dayPlan;
    });
    if (saved === 0) {
      showToast("No trip looks to save yet. Plan a trip first.");
      return;
    }
    setState((prev) => ({ ...prev, plan: nextPlan }));
    showToast(`Saved ${saved} trip look${saved === 1 ? "" : "s"} to your week.`);
  }

  function handleInsightsAction(action: string) {
    if (action === "open-laundry") setLaundryOpen(true);
    else if (action === "filter-casual") openWardrobePreset({ dress: "casual", nonce: Date.now() });
    else if (action === "filter-dress") {
      openWardrobePreset({ dress: rules.dressPack === "uniform" ? "uniform" : "smart", nonce: Date.now() });
    } else if (action === "add-item") setAddOpen(true);
    else if (action === "go-today") setTab("today");
    else if (action === "open-settings") setSettingsOpen(true);
  }

  function selectDay(day: DayInfo) {
    setSelectedDay(day);
  }

  function handleTogglePack(packId: string, enabled: boolean) {
    const pack = packs.find((p) => p.id === packId);
    setState((prev) => ({ ...prev, packs: updatePack(prev.packs, packId, { enabled }) }));
    showToast(
      enabled
        ? `${pack?.name ?? "Pack"} enabled — picks update straight away.`
        : `${pack?.name ?? "Pack"} disabled — its rules no longer apply.`,
    );
  }

  function handleToggleRule(packId: string, ruleId: RuleId, enabled: boolean) {
    setState((prev) => ({ ...prev, packs: togglePackRule(prev.packs, packId, ruleId, enabled) }));
  }

  function handleSetWarmthCap(packId: string, value: number) {
    setState((prev) => ({ ...prev, packs: updatePack(prev.packs, packId, { warmthCap: value }) }));
  }

  function handleSetScheduleDay(packId: string, day: DayKey, dayType: DayType) {
    setState((prev) => ({ ...prev, packs: setPackSchedule(prev.packs, packId, day, dayType) }));
  }

  function handleResetPacks() {
    setState((prev) => ({ ...prev, packs: defaultPacks() }));
    showToast("Constraint packs reset to defaults.");
  }

  function handleSaveAi(settings: AiSettings) {
    saveAiSettings(settings);
    setAiSettings(settings);
    showToast(hasAiKey(settings) ? "AI settings saved — your key stays in this browser." : "AI settings saved.");
  }

  function handleClearAi() {
    clearAiSettings();
    setAiSettings(defaultAiSettings());
    showToast("AI key removed from this browser.");
  }

  function handleResetData() {
    try {
      window.localStorage.removeItem("wardrobed-state-v1");
      window.localStorage.removeItem("wardrobed-ai-v1");
    } catch {
      /* ignore */
    }
    window.location.reload();
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div>
            <p className="brand__name">Wardrobed</p>
            <p className="brand__tag">Your wardrobe, edited.</p>
          </div>
        </div>

        <nav className="nav" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label }, index) => {
            const active = tab === id;
            const count =
              id === "wardrobe" ? items.length : id === "week" ? plannedCount : undefined;
            return (
              <button
                key={id}
                type="button"
                className={`nav__item ${active ? "is-active" : ""}`}
                onClick={() => setTab(id)}
                aria-current={active ? "page" : undefined}
              >
                <span className="nav__index" aria-hidden>
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span>{label}</span>
                {count !== undefined && <span className="nav__count">{count}</span>}
              </button>
            );
          })}
        </nav>

        <button type="button" className="sidebar__settings" onClick={() => setSettingsOpen(true)} data-open-settings>
          <Settings2 size={15} aria-hidden /> Rules &amp; settings
        </button>

        <section className="sidebar-card laundry-card">
          <div className="sidebar-card__head">
            <span className="sidebar-card__title">
              <ShoppingBasket size={15} aria-hidden /> Laundry basket
            </span>
            <span className={`count-badge ${laundryItems.length > 0 ? "is-active" : ""}`}>{laundryItems.length}</span>
          </div>
          {laundryItems.length === 0 ? (
            <p className="laundry-card__empty">Everything is clean and ready to wear.</p>
          ) : (
            <>
              <div className="laundry-card__thumbs">
                {laundryItems.slice(0, 4).map((item) => (
                  <span key={item.id} className="laundry-card__thumb" title={item.name}>
                    <ItemImage item={item} />
                  </span>
                ))}
                {laundryItems.length > 4 && (
                  <span className="laundry-card__more">+{laundryItems.length - 4}</span>
                )}
              </div>
              {(laundryDressCount > 0 || laundryCasualCount > 0) && (
                <p className="laundry-card__warning">
                  {laundryDressCount > 0 && `${laundryDressCount} dress-code`}
                  {laundryDressCount > 0 && laundryCasualCount > 0 && " · "}
                  {laundryCasualCount > 0 && `${laundryCasualCount} casual`}
                  {" "}in laundry
                </p>
              )}
            </>
          )}
          <button type="button" className="btn btn--secondary btn--sm btn--full" onClick={() => setLaundryOpen(true)}>
            Open basket
          </button>
        </section>

        <section className="sidebar-card presets-card">
          <div className="sidebar-card__head">
            <span className="sidebar-card__title">
              <Bookmark size={15} aria-hidden /> Presets
            </span>
            <span className={`count-badge ${presets.length > 0 ? "is-active" : ""}`}>{presets.length}</span>
          </div>
          <p className="laundry-card__empty">
            {presets.length === 0
              ? "Save your own looks — as many as you like."
              : `${presets.length} saved look${presets.length === 1 ? "" : "s"} ready to apply.`}
          </p>
          <button type="button" className="btn btn--secondary btn--sm btn--full" onClick={() => setPresetsOpen(true)}>
            Open presets
          </button>
        </section>

        <section className="sidebar-card wishlist-card">
          <div className="sidebar-card__head">
            <span className="sidebar-card__title">
              <ShoppingBag size={15} aria-hidden /> Wishlist sandbox
            </span>
            <span className={`count-badge ${wishlist.length > 0 ? "is-active" : ""}`}>{wishlist.length}</span>
          </div>
          <p className="laundry-card__empty">
            {wishlist.length === 0
              ? "Try a piece before you buy — see the new looks it unlocks."
              : `${wishlist.length} saved piece${wishlist.length === 1 ? "" : "s"} to compare.`}
          </p>
          <button type="button" className="btn btn--secondary btn--sm btn--full" onClick={() => openWishlist()}>
            Open wishlist
          </button>
        </section>

        <section className="sidebar-card travel-card">
          <div className="sidebar-card__head">
            <span className="sidebar-card__title">
              <Luggage size={15} aria-hidden /> Travel capsule
            </span>
            <span className={`count-badge ${tripPackedCount > 0 ? "is-active" : ""}`}>{tripPackedCount}</span>
          </div>
          <p className="laundry-card__empty">
            {tripPackedCount > 0
              ? `${tripPackedCount} piece${tripPackedCount === 1 ? "" : "s"} packed for ${tripSettings.name || "your trip"}.`
              : "Pack light: day-by-day looks, checklist and re-wear plan."}
          </p>
          <button type="button" className="btn btn--secondary btn--sm btn--full" onClick={() => setTravelOpen(true)}>
            Open planner
          </button>
        </section>

        <section className="sidebar-card weather-card">
          <div className="sidebar-card__head">
            <span className="sidebar-card__title">
              <WeatherIcon weather={outfitWeather} /> Weather
            </span>
            <span className="weather-card__value">{weatherLabel(outfitWeather)}</span>
          </div>
          <WeatherBadge live={live} selectedDate={selectedDay.isoDate} weatherMode={outfitWeather} source={state.weatherSource} />
          {isMobileNav ? (
            <div className="weather-glass weather-glass--css">
              <div className="weather-switch weather-switch--full" role="group" aria-label="Weather mode">
                {(["cold", "mild", "warm"] as WeatherMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`weather-switch__btn ${outfitWeather === mode ? "is-active" : ""}`}
                    onClick={() => setWeather(mode)}
                    aria-pressed={outfitWeather === mode}
                  >
                    <WeatherIcon weather={mode} size={13} /> {weatherLabel(mode)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <GlassSurface className="weather-glass" type="pill" ariaLabel="Weather mode">
              <div className="weather-switch weather-switch--full" role="group" aria-label="Weather mode">
                {(["cold", "mild", "warm"] as WeatherMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`weather-switch__btn ${outfitWeather === mode ? "is-active" : ""}`}
                    onClick={() => setWeather(mode)}
                    aria-pressed={outfitWeather === mode}
                  >
                    <WeatherIcon weather={mode} size={13} /> {weatherLabel(mode)}
                  </button>
                ))}
              </div>
            </GlassSurface>
          )}
          <p className="weather-card__hint">
            {state.weatherSource === "manual"
              ? "Manual override. Pick Live to follow the forecast."
              : live.snapshot
                ? `Live from ${live.snapshot.location.label} · ${weatherLabel(outfitWeather)} mode for ${selectedDay.short}.`
                : "Loading live weather… using London fallback."}
          </p>
          {state.weatherSource === "manual" && (
            <button
              type="button"
              className="btn btn--ghost btn--sm btn--full"
              onClick={() => setState((prev) => ({ ...prev, weatherSource: "live" }))}
            >
              Use live weather
            </button>
          )}
        </section>

        <div className="sidebar__foot">
          <p>{items.length} distinct · {v2Physical} physical · {v2Ties} ties</p>
          <p>{dailySlotsLabel(rules.dressPack)}</p>
        </div>
      </aside>

      <div className="mobile-topbar">
        <div className="brand brand--mobile">
          <span className="brand__mark" aria-hidden>
            <Shirt size={18} strokeWidth={1.8} />
          </span>
          <div>
            <p className="brand__name">Wardrobed</p>
            <p className="brand__tag">Your wardrobe, edited.</p>
          </div>
        </div>
        <div className="mobile-topbar__actions">
          <button
            type="button"
            className="mobile-laundry-btn mobile-settings-btn"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open rules and settings"
            data-open-settings-mobile
          >
            <Settings2 size={18} aria-hidden />
          </button>
          <button
            type="button"
            className="mobile-laundry-btn mobile-presets-btn"
            onClick={() => setPresetsOpen(true)}
            aria-label={`Open presets, ${presets.length} saved`}
          >
            <Bookmark size={18} aria-hidden />
            {presets.length > 0 && <span>{presets.length}</span>}
          </button>
          <button
            type="button"
            className="mobile-laundry-btn"
            onClick={() => setLaundryOpen(true)}
            aria-label={`Open laundry basket, ${laundryItems.length} items`}
          >
            <ShoppingBasket size={18} aria-hidden />
            {laundryItems.length > 0 && <span>{laundryItems.length}</span>}
          </button>
        </div>
      </div>

      <main className="main">
        <div className="main__inner">
          {tab === "today" && (
            <TodayView
              items={items}
              laundry={state.laundry}
              worn={state.worn}
              weather={outfitWeather}
              onWeatherChange={setWeather}
              liveWeather={live}
              weatherSource={state.weatherSource ?? "live"}
              onUseLiveWeather={() => setState((prev) => ({ ...prev, weatherSource: "live" }))}
              today={today}
              days={days}
              selectedDay={selectedDay}
              onSelectDay={selectDay}
              onWear={logWear}
              onSendToLaundry={sendToLaundry}
              onOpenItem={openItem}
              onOpenLaundry={() => setLaundryOpen(true)}
              onPlanOutfit={planOutfit}
              onGoToWeek={() => setTab("week")}
              onGoToWardrobe={() => setTab("wardrobe")}
              onGoToInsights={() => setTab("insights")}
              onOpenSettings={() => setSettingsOpen(true)}
              learning={state.learning}
              onLearn={learn}
              toast={showToast}
              onSavePreset={savePreset}
              presetRequest={presetRequest}
              onPresetRequestHandled={() => setPresetRequest(null)}
              rules={rules}
              aiSettings={aiSettings}
            />
          )}

          {tab === "wardrobe" && (
            <WardrobeView
              items={items}
              laundry={state.laundry}
              favorites={state.favorites}
              rules={rules}
              preset={wardrobePreset}
              onOpenItem={openItem}
              onToggleLaundry={toggleLaundry}
              onToggleFavorite={toggleFavorite}
              onAddItem={() => setAddOpen(true)}
            />
          )}

          {tab === "week" && (
            <WeekView
              items={items}
              laundry={state.laundry}
              worn={state.worn}
              weather={outfitWeather}
              weatherForDate={(iso) =>
                state.weatherSource === "manual" ? state.weather : weatherModeForDate(live.snapshot, iso, state.weather)
              }
              today={today}
              days={days}
              plan={state.plan}
              rules={rules}
              onSetPlan={setPlan}
              onClearPlan={clearPlan}
              onWear={logWear}
              onOpenItem={openItem}
              onOpenLaundry={() => setLaundryOpen(true)}
              learning={state.learning}
              onLearn={learn}
              toast={showToast}
              onOpenTravel={() => setTravelOpen(true)}
            />
          )}

          {tab === "insights" && insights && (
            <InsightsView
              items={items}
              insights={insights}
              learning={state.learning}
              rules={rules}
              gapAnalysis={gapAnalysis}
              wishlistCount={wishlist.length}
              onOpenLaundry={() => setLaundryOpen(true)}
              onFilterCasual={() => openWardrobePreset({ dress: "casual", nonce: Date.now() })}
              onFilterDress={() =>
                openWardrobePreset({ dress: rules.dressPack === "uniform" ? "uniform" : "smart", nonce: Date.now() })
              }
              onAddItem={() => setAddOpen(true)}
              onGoToday={() => setTab("today")}
              onOpenItem={openItem}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenWishlist={() => openWishlist()}
              onTryWishlist={(draft) => openWishlist(draft)}
            />
          )}
        </div>
      </main>

      {isMobileNav ? (
        <div className="mobile-nav-glass mobile-nav-glass--css">
          <nav className="mobile-nav mobile-nav--glass" aria-label="Mobile navigation">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`mobile-nav__item ${active ? "is-active" : ""}`}
                  onClick={() => setTab(id)}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon size={19} strokeWidth={1.8} aria-hidden />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      ) : (
        <nav className="mobile-nav" aria-label="Mobile navigation" style={{ display: "none" }}>
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                className={`mobile-nav__item ${active ? "is-active" : ""}`}
                onClick={() => setTab(id)}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={19} strokeWidth={1.8} aria-hidden />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      )}

      <TravelPlanner
        open={travelOpen}
        items={items}
        laundry={state.laundry}
        worn={state.worn}
        today={today}
        learning={state.learning}
        rules={rules}
        trip={tripSettings}
        checklist={tripChecklist}
        onTripChange={setTripSettings}
        onChecklistChange={setTripChecklist}
        onSaveToWeek={saveTripToWeek}
        onOpenItem={openItem}
        onClose={() => setTravelOpen(false)}
        toast={showToast}
      />

      {selectedItem && (
        <ItemModal
          item={selectedItem}
          inLaundry={state.laundry.includes(selectedItem.id)}
          favorite={state.favorites.includes(selectedItem.id)}
          wear={state.worn[selectedItem.id]}
          comboCount={comboCountForItem(selectedItem, items, state.laundry, outfitWeather, rules)}
          todayIso={today.isoDate}
          onClose={() => setSelectedItemId(null)}
          onToggleLaundry={toggleLaundry}
          onToggleFavorite={toggleFavorite}
          onLogWear={logSingleWear}
          onDeleteCustom={deleteCustomItem}
        />
      )}

      {addOpen && (
        <AddItemModal aiSettings={aiSettings} onClose={() => setAddOpen(false)} onAdd={addItem} />
      )}

      <LaundryDrawer
        open={laundryOpen}
        items={items}
        laundry={state.laundry}
        dressPack={rules.dressPack}
        onClose={() => setLaundryOpen(false)}
        onToggleLaundry={toggleLaundry}
        onMarkAllClean={markAllClean}
        onOpenItem={openItem}
      />

      <PresetsDrawer
        open={presetsOpen}
        presets={presets}
        items={items}
        slots={getSlotsForDay(selectedDay.type)}
        dressPack={rules.dressPack}
        rules={rules}
        onClose={() => setPresetsOpen(false)}
        onApply={applyPresetToToday}
        onAddToWeek={addPresetToWeek}
        onEdit={editPreset}
        onDuplicate={(preset) => duplicatePreset(preset.id)}
        onDelete={(preset) => deletePreset(preset.id)}
        onNew={newPreset}
      />

      <WishlistDrawer
        open={wishlistOpen}
        items={items}
        laundry={state.laundry}
        worn={state.worn}
        weather={outfitWeather}
        todayIso={today.isoDate}
        learning={state.learning}
        rules={rules}
        wishlist={wishlist}
        initialDraft={wishlistDraft}
        onClose={closeWishlist}
        onSave={saveWishlist}
        onRemove={removeWishlist}
        onConvert={convertWishlist}
        onAddDraft={addDraftToWardrobe}
      />

      <SettingsPanel
        open={settingsOpen}
        packs={packs}
        aiSettings={aiSettings}
        onClose={() => setSettingsOpen(false)}
        onTogglePack={handleTogglePack}
        onToggleRule={handleToggleRule}
        onSetWarmthCap={handleSetWarmthCap}
        onSetScheduleDay={handleSetScheduleDay}
        onResetPacks={handleResetPacks}
        onSaveAi={handleSaveAi}
        onClearAi={handleClearAi}
        onResetData={handleResetData}
      />

      {toastMessage && (
        <div className="toast" role="status" aria-live="polite">
          <Check size={15} aria-hidden />
          <span>{toastMessage}</span>
          <button type="button" className="toast__close" onClick={() => setToastMessage(null)} aria-label="Dismiss notification">
            <X size={14} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [sharedParam] = useState<string | null>(() =>
    typeof window === "undefined" ? null : readSharedLookParam(window.location.search, window.location.hash),
  );
  if (sharedParam !== null) return <SharedLookView param={sharedParam} />;
  return <WardrobedApp />;
}
