import {
  AlertCircle,
  Check,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  Loader2,
  LocateFixed,
  MapPin,
  Moon,
  RefreshCw,
  Sun,
  Thermometer,
  Wind,
} from "lucide-react";
import type { WeatherMode } from "../types";
import type { DailyWeather, GeoLocation, LiveWeatherSnapshot, WeatherIconKey } from "../lib/weather";
import {
  DEFAULT_LOCATION,
  coordsLabel,
  formatDayLabel,
  formatPrecipProb,
  formatTemp,
  formatTempValue,
  formatUpdatedAt,
  formatWind,
  isWetCode,
  localIsoDate,
  locationLabel,
  todayIsoForSnapshot,
  weatherModeAdvice,
  weatherModeForDate,
  weatherModeLabel,
} from "../lib/weather";
import type { GeoRequestStatus, LiveWeatherStatus, UseLiveWeatherResult } from "../lib/useLiveWeather";
import "./live-weather.css";

type LiveProp = Pick<
  UseLiveWeatherResult,
  "status" | "snapshot" | "error" | "location" | "refreshing" | "geoStatus" | "geoError" | "refresh" | "useMyLocation"
>;

const WEATHER_ICONS: Record<WeatherIconKey, typeof Sun> = {
  clear: Sun,
  "partly-cloudy": CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  showers: CloudRain,
  snow: CloudSnow,
  thunder: CloudLightning,
};

export function WeatherGlyph({
  iconKey,
  size = 24,
  isDay = true,
  className,
}: {
  iconKey: WeatherIconKey;
  size?: number;
  isDay?: boolean;
  className?: string;
}) {
  const Icon = iconKey === "clear" && !isDay ? Moon : WEATHER_ICONS[iconKey] ?? Cloud;
  return <Icon size={size} strokeWidth={1.75} aria-hidden className={className} />;
}

export function WeatherModeChip({ mode, size = "md" }: { mode: WeatherMode; size?: "sm" | "md" }) {
  return (
    <span className={`live-weather-chip live-weather-chip--${mode} live-weather-chip--${size}`}>
      {weatherModeLabel(mode)}
    </span>
  );
}

function resolveSnapshot(
  snapshot: LiveWeatherSnapshot | null | undefined,
  live: LiveProp | undefined,
): LiveWeatherSnapshot | null {
  if (snapshot !== undefined) return snapshot;
  return live?.snapshot ?? null;
}

function resolveLocation(
  location: GeoLocation | undefined,
  live: LiveProp | undefined,
  snapshot: LiveWeatherSnapshot | null,
): GeoLocation {
  return location ?? live?.location ?? snapshot?.location ?? DEFAULT_LOCATION;
}

function dayModeFor(snapshot: LiveWeatherSnapshot, day: DailyWeather, todayIso: string): WeatherMode {
  if (day.isoDate === todayIso) return snapshot.current.mode;
  return day.mode;
}

function DayCell({
  day,
  todayIso,
  mode,
  isToday,
  isSelected,
  onSelect,
  variant,
}: {
  day: DailyWeather;
  todayIso: string;
  mode: WeatherMode;
  isToday: boolean;
  isSelected: boolean;
  onSelect?: (isoDate: string) => void;
  variant: "panel" | "strip";
}) {
  const label = formatDayLabel(day.isoDate, todayIso);
  const className = [
    "live-weather-day",
    `live-weather-day--${variant}`,
    isToday ? "is-today" : "",
    isSelected ? "is-selected" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const body = (
    <>
      <span className="live-weather-day__name">{label}</span>
      <span className="live-weather-day__glyph">
        <WeatherGlyph iconKey={day.icon} size={variant === "strip" ? 20 : 22} />
      </span>
      <span className="live-weather-day__cond">{day.label}</span>
      <span className="live-weather-day__temps">
        <strong>{formatTempValue(day.maxC)}</strong>
        <span>{formatTempValue(day.minC)}</span>
      </span>
      <span className="live-weather-day__rain">
        <Droplets size={12} aria-hidden /> {formatPrecipProb(day.precipProb)}
      </span>
      <WeatherModeChip mode={mode} size="sm" />
    </>
  );
  const ariaLabel = `${label}: ${day.label}, high ${formatTemp(day.maxC)}, low ${formatTemp(day.minC)}, ${formatPrecipProb(day.precipProb)} chance of rain, ${weatherModeLabel(mode)}`;
  if (onSelect) {
    return (
      <button
        type="button"
        className={className}
        onClick={() => onSelect(day.isoDate)}
        aria-pressed={isSelected}
        aria-label={ariaLabel}
      >
        {body}
      </button>
    );
  }
  return (
    <div className={className} role="group" aria-label={ariaLabel}>
      {body}
    </div>
  );
}

export type LiveWeatherPanelProps = {
  live?: LiveProp;
  snapshot?: LiveWeatherSnapshot | null;
  status?: LiveWeatherStatus;
  error?: string | null;
  location?: GeoLocation;
  refreshing?: boolean;
  geoStatus?: GeoRequestStatus;
  geoError?: string | null;
  onRefresh?: () => void;
  onUseMyLocation?: () => void | Promise<void>;
  selectedDate?: string;
  onSelectDate?: (isoDate: string) => void;
  weatherMode?: WeatherMode;
  onUseMode?: (mode: WeatherMode) => void;
  source?: "live" | "manual";
  className?: string;
};

export function LiveWeatherPanel({
  live,
  snapshot,
  status,
  error,
  location,
  refreshing,
  geoStatus,
  geoError,
  onRefresh,
  onUseMyLocation,
  selectedDate,
  onSelectDate,
  weatherMode,
  onUseMode,
  source = "live",
  className,
}: LiveWeatherPanelProps) {
  const snap = resolveSnapshot(snapshot, live);
  const st: LiveWeatherStatus = status ?? live?.status ?? (snap ? "ready" : "idle");
  const err = error !== undefined ? error : live?.error ?? null;
  const loc = resolveLocation(location, live, snap);
  const isRefreshing = refreshing ?? live?.refreshing ?? st === "loading";
  const geoSt: GeoRequestStatus = geoStatus ?? live?.geoStatus ?? "idle";
  const geoErr = geoError !== undefined ? geoError : live?.geoError ?? null;
  const refresh = onRefresh ?? live?.refresh;
  const useMyLocation = onUseMyLocation ?? live?.useMyLocation;

  const todayIso = snap ? todayIsoForSnapshot(snap) : localIsoDate();
  const today = snap?.daily[0] ?? null;
  const selectedDay = selectedDate ? snap?.daily.find((day) => day.isoDate === selectedDate) ?? null : null;
  const fallbackMode: WeatherMode = snap?.current.mode ?? "mild";
  const dayMode: WeatherMode = snap
    ? weatherModeForDate(snap, selectedDate ?? todayIso, fallbackMode)
    : "mild";
  const wet = snap
    ? selectedDay && selectedDay.isoDate !== todayIso
      ? isWetCode(selectedDay.code) || selectedDay.precipProb >= 50
      : isWetCode(snap.current.code) || snap.current.precipMm >= 0.2 || (today?.precipProb ?? 0) >= 50
    : false;
  const advice = weatherModeAdvice(dayMode, wet);
  const selectedLabel =
    selectedDate && selectedDate !== todayIso ? `${formatDayLabel(selectedDate, todayIso)} outlook` : "Today's outfit note";

  return (
    <section className={`live-weather-panel ${className ?? ""}`.trim()} aria-label="Live weather">
      <header className="live-weather-panel__head">
        <div className="live-weather-panel__place">
          <span className="live-weather-eyebrow">
            <MapPin size={14} aria-hidden /> {locationLabel(loc)}
          </span>
          {loc.source === "geolocation" ? (
            <span className="live-weather-coords">{coordsLabel(loc.lat, loc.lon)}</span>
          ) : null}
        </div>
        <div className="live-weather-panel__actions">
          <span className={`live-weather-source ${source === "manual" ? "is-manual" : "is-live"}`}>
            <span className="live-weather-source__dot" aria-hidden />
            {source === "manual" ? "Manual mode" : "Live weather"}
          </span>
          {refresh ? (
            <button
              type="button"
              className="live-weather-icon-btn"
              onClick={() => refresh()}
              disabled={isRefreshing}
              aria-label="Refresh live weather"
              title="Refresh weather"
            >
              <RefreshCw size={16} aria-hidden className={isRefreshing ? "live-weather-spin" : undefined} />
            </button>
          ) : null}
        </div>
      </header>

      {snap ? (
        <>
          <div className="live-weather-hero">
            <div className="live-weather-hero__main">
              <div className="live-weather-hero__temp">
                <span className="live-weather-hero__value">{formatTempValue(snap.current.tempC)}</span>
                <span className="live-weather-hero__unit">C</span>
              </div>
              <div className="live-weather-hero__glyph" data-icon={snap.current.icon}>
                <WeatherGlyph iconKey={snap.current.icon} isDay={snap.current.isDay} size={42} />
              </div>
            </div>
            <div className="live-weather-hero__copy">
              <p className="live-weather-hero__condition">{snap.current.label}</p>
              <p className="live-weather-hero__feels">Feels like {formatTemp(snap.current.feelsLikeC)}</p>
              <div className="live-weather-hero__meta">
                <span>
                  <Wind size={14} aria-hidden /> {formatWind(snap.current.windKph)}
                </span>
                <span>
                  <Droplets size={14} aria-hidden />{" "}
                  {today ? `${formatPrecipProb(today.precipProb)} rain` : `${snap.current.precipMm.toFixed(1)} mm`}
                </span>
                {today ? (
                  <span>
                    <Thermometer size={14} aria-hidden /> H {formatTempValue(today.maxC)} · L {formatTempValue(today.minC)}
                  </span>
                ) : null}
                <span className="live-weather-hero__updated">{formatUpdatedAt(snap.fetchedAt)}</span>
              </div>
            </div>
          </div>

          <div className="live-weather-controls">
            {useMyLocation ? (
              <button
                type="button"
                className="live-weather-locate"
                onClick={() => void useMyLocation()}
                disabled={geoSt === "requesting"}
              >
                {geoSt === "requesting" ? (
                  <Loader2 size={15} aria-hidden className="live-weather-spin" />
                ) : (
                  <LocateFixed size={15} aria-hidden />
                )}
                {geoSt === "requesting" ? "Finding your location…" : "Use my location"}
              </button>
            ) : null}
            {loc.source === "geolocation" ? (
              <span className="live-weather-located">
                <Check size={14} aria-hidden /> Using your location
              </span>
            ) : null}
          </div>

          {geoSt === "denied" || geoSt === "unavailable" ? (
            <p className="live-weather-notice live-weather-notice--warn" role="status">
              <AlertCircle size={15} aria-hidden />{" "}
              {geoErr ?? "Location permission was denied. Showing London instead."}
            </p>
          ) : null}

          {err ? (
            <p className="live-weather-notice" role="status">
              <AlertCircle size={15} aria-hidden /> {err} Showing the last saved forecast.
            </p>
          ) : null}

          <div className={`live-weather-advice live-weather-advice--${dayMode}`}>
            <div className="live-weather-advice__head">
              <span className="live-weather-advice__title">{selectedLabel}</span>
              <WeatherModeChip mode={dayMode} />
            </div>
            <p className="live-weather-advice__text">{advice}</p>
            {onUseMode ? (
              weatherMode === dayMode ? (
                <span className="live-weather-advice__applied">
                  <Check size={14} aria-hidden /> Outfit engine set to {weatherModeLabel(dayMode)}
                </span>
              ) : (
                <button type="button" className="live-weather-apply" onClick={() => onUseMode(dayMode)}>
                  Use {weatherModeLabel(dayMode)} mode for outfits
                </button>
              )
            ) : null}
          </div>

          <div className="live-weather-forecast">
            <div className="live-weather-forecast__head">
              <h3 className="live-weather-forecast__title">7-day forecast</h3>
              {onSelectDate ? <span className="live-weather-forecast__hint">Tap a day to plan for it</span> : null}
            </div>
            <ol className="live-weather-days">
              {snap.daily.map((day) => {
                const isToday = day.isoDate === todayIso;
                const isSelected = selectedDate ? day.isoDate === selectedDate : isToday;
                return (
                  <li key={day.isoDate}>
                    <DayCell
                      day={day}
                      todayIso={todayIso}
                      mode={dayModeFor(snap, day, todayIso)}
                      isToday={isToday}
                      isSelected={isSelected}
                      onSelect={onSelectDate}
                      variant="panel"
                    />
                  </li>
                );
              })}
            </ol>
          </div>

          <p className="live-weather-foot">
            Forecast from Open-Meteo{isRefreshing ? " · refreshing…" : ""}
          </p>
        </>
      ) : st === "error" ? (
        <div className="live-weather-empty live-weather-empty--error" role="alert">
          <AlertCircle size={24} aria-hidden />
          <p className="live-weather-empty__title">Live weather is unavailable right now</p>
          <p className="live-weather-empty__text">{err ?? "Couldn't load the forecast. Check your connection and try again."}</p>
          <div className="live-weather-empty__actions">
            {refresh ? (
              <button type="button" onClick={() => refresh()}>
                Try again
              </button>
            ) : null}
            {useMyLocation ? (
              <button type="button" onClick={() => void useMyLocation()} disabled={geoSt === "requesting"}>
                {geoSt === "requesting" ? "Finding your location…" : "Use my location"}
              </button>
            ) : null}
          </div>
          {geoSt === "denied" || geoSt === "unavailable" ? (
            <p className="live-weather-notice live-weather-notice--warn" role="status">
              <AlertCircle size={15} aria-hidden />{" "}
              {geoErr ?? "Location permission was denied. Showing London instead."}
            </p>
          ) : null}
        </div>
      ) : st === "idle" ? (
        <div className="live-weather-empty">
          <CloudSun size={24} aria-hidden />
          <p className="live-weather-empty__title">Live weather is paused</p>
          <p className="live-weather-empty__text">
            Load the forecast for {locationLabel(loc)} to see current conditions and the week ahead.
          </p>
          {refresh ? (
            <div className="live-weather-empty__actions">
              <button type="button" onClick={() => refresh()}>
                Load weather
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="live-weather-empty" role="status">
          <Loader2 size={24} aria-hidden className="live-weather-spin" />
          <p className="live-weather-empty__title">Fetching live weather for {locationLabel(loc)}…</p>
          <p className="live-weather-empty__text">Current conditions and a 7-day forecast will appear here.</p>
        </div>
      )}
    </section>
  );
}

export type WeatherBadgeProps = {
  live?: LiveProp;
  snapshot?: LiveWeatherSnapshot | null;
  location?: GeoLocation;
  status?: LiveWeatherStatus;
  error?: string | null;
  weatherMode?: WeatherMode;
  selectedDate?: string;
  source?: "live" | "manual";
  className?: string;
};

export function WeatherBadge({
  live,
  snapshot,
  location,
  status,
  error,
  weatherMode,
  selectedDate,
  source = "live",
  className,
}: WeatherBadgeProps) {
  const snap = resolveSnapshot(snapshot, live);
  const st: LiveWeatherStatus = status ?? live?.status ?? (snap ? "ready" : "idle");
  const err = error !== undefined ? error : live?.error ?? null;
  const loc = resolveLocation(location, live, snap);
  const todayIso = snap ? todayIsoForSnapshot(snap) : localIsoDate();
  const mode: WeatherMode = snap
    ? weatherMode ?? weatherModeForDate(snap, selectedDate ?? todayIso, snap.current.mode)
    : "mild";

  return (
    <div className={`live-weather-badge ${className ?? ""}`.trim()} role="group" aria-label="Current weather">
      {snap ? (
        <>
          <span className="live-weather-badge__glyph" data-icon={snap.current.icon}>
            <WeatherGlyph iconKey={snap.current.icon} isDay={snap.current.isDay} size={18} />
          </span>
          <span className="live-weather-badge__main">
            <span className="live-weather-badge__temp">{formatTemp(snap.current.tempC)}</span>
            <span className="live-weather-badge__label">{snap.current.label}</span>
          </span>
          <span className="live-weather-badge__place">
            <MapPin size={13} aria-hidden /> {locationLabel(loc)}
          </span>
          <WeatherModeChip mode={mode} size="sm" />
          {source === "manual" ? <span className="live-weather-badge__source">Manual</span> : null}
        </>
      ) : (
        <>
          <span className="live-weather-badge__glyph" data-icon="cloudy">
            {st === "error" ? (
              <AlertCircle size={18} aria-hidden />
            ) : (
              <Loader2 size={18} aria-hidden className="live-weather-spin" />
            )}
          </span>
          <span className="live-weather-badge__muted">
            {st === "error" ? err ?? "Weather unavailable" : st === "idle" ? "Live weather paused" : "Loading weather…"}
          </span>
        </>
      )}
    </div>
  );
}

export type WeatherForecastStripProps = {
  live?: LiveProp;
  snapshot?: LiveWeatherSnapshot | null;
  location?: GeoLocation;
  status?: LiveWeatherStatus;
  error?: string | null;
  selectedDate?: string;
  onSelectDate?: (isoDate: string) => void;
  weatherMode?: WeatherMode;
  title?: string;
  className?: string;
};

export function WeatherForecastStrip({
  live,
  snapshot,
  location,
  status,
  error,
  selectedDate,
  onSelectDate,
  weatherMode,
  title = "Week ahead",
  className,
}: WeatherForecastStripProps) {
  const snap = resolveSnapshot(snapshot, live);
  const st: LiveWeatherStatus = status ?? live?.status ?? (snap ? "ready" : "idle");
  const err = error !== undefined ? error : live?.error ?? null;
  const loc = resolveLocation(location, live, snap);
  const todayIso = snap ? todayIsoForSnapshot(snap) : localIsoDate();

  return (
    <section className={`live-weather-strip ${className ?? ""}`.trim()} aria-label="Weather forecast">
      <div className="live-weather-strip__head">
        <span className="live-weather-strip__title">
          <MapPin size={13} aria-hidden /> {title} · {locationLabel(loc)}
        </span>
        {weatherMode ? <WeatherModeChip mode={weatherMode} size="sm" /> : null}
      </div>
      {snap ? (
        <div className="live-weather-strip__track">
          {snap.daily.map((day) => {
            const isToday = day.isoDate === todayIso;
            const isSelected = selectedDate ? day.isoDate === selectedDate : isToday;
            return (
              <DayCell
                key={day.isoDate}
                day={day}
                todayIso={todayIso}
                mode={dayModeFor(snap, day, todayIso)}
                isToday={isToday}
                isSelected={isSelected}
                onSelect={onSelectDate}
                variant="strip"
              />
            );
          })}
        </div>
      ) : (
        <p className="live-weather-strip__empty" role="status">
          {st === "error" ? err ?? "Weather unavailable right now." : st === "idle" ? "Live weather paused." : "Loading forecast…"}
        </p>
      )}
    </section>
  );
}
