import { useCallback, useEffect, useRef, useState } from "react";
import type { GeoLocation, LiveWeatherSnapshot } from "./weather";
import {
  DEFAULT_LOCATION,
  WEATHER_CACHE_TTL_MS,
  clearSavedLocation,
  coordsLabel,
  fetchLiveWeather,
  geolocationPermissionState,
  isAbortError,
  isSnapshotFresh,
  readCachedWeather,
  readSavedLocation,
  requestGeolocation,
  sameLocation,
  saveLocation,
  writeCachedWeather,
} from "./weather";

export type LiveWeatherStatus = "idle" | "loading" | "ready" | "error";
export type GeoRequestStatus = "idle" | "requesting" | "denied" | "unavailable";

export type UseLiveWeatherOptions = {
  autoLoad?: boolean;
  defaultLocation?: GeoLocation;
  cacheTtlMs?: number;
};

export type UseLiveWeatherResult = {
  status: LiveWeatherStatus;
  snapshot: LiveWeatherSnapshot | null;
  error: string | null;
  location: GeoLocation;
  usingGeolocation: boolean;
  refreshing: boolean;
  geoStatus: GeoRequestStatus;
  geoError: string | null;
  refresh: () => void;
  useMyLocation: () => Promise<void>;
  setLocation: (loc: GeoLocation) => void;
  clearLocation: () => void;
};

export function useLiveWeather(options: UseLiveWeatherOptions = {}): UseLiveWeatherResult {
  const { autoLoad = true, defaultLocation = DEFAULT_LOCATION, cacheTtlMs = WEATHER_CACHE_TTL_MS } = options;
  const defaultLocationRef = useRef(defaultLocation);
  defaultLocationRef.current = defaultLocation;

  const [initial] = useState(() => {
    const saved = readSavedLocation();
    const loc = saved ?? defaultLocation;
    const cached = readCachedWeather();
    const matching = cached && sameLocation(cached.location, loc) ? cached : null;
    return {
      loc,
      cached: matching,
      fresh: isSnapshotFresh(matching, Date.now(), cacheTtlMs),
      hadSaved: saved !== null,
    };
  });

  const [location, setLocationState] = useState<GeoLocation>(initial.loc);
  const [snapshot, setSnapshot] = useState<LiveWeatherSnapshot | null>(initial.cached);
  const [status, setStatus] = useState<LiveWeatherStatus>(() => {
    if (!autoLoad) return "idle";
    return initial.fresh ? "ready" : "loading";
  });
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geoStatus, setGeoStatus] = useState<GeoRequestStatus>("idle");
  const [geoError, setGeoError] = useState<string | null>(null);

  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const locationRef = useRef(location);
  locationRef.current = location;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const load = useCallback(async (target: GeoLocation) => {
    const requestId = ++requestIdRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const existing = snapshotRef.current;
    const hasSnapshot = existing !== null && sameLocation(existing.location, target);
    if (!hasSnapshot) setStatus("loading");
    setRefreshing(true);
    setError(null);

    try {
      const next = await fetchLiveWeather(target, { signal: controller.signal });
      if (requestId !== requestIdRef.current) return;
      setSnapshot(next);
      writeCachedWeather(next);
      setStatus("ready");
      setError(null);
    } catch (err) {
      if (requestId !== requestIdRef.current || isAbortError(err)) return;
      const message = err instanceof Error ? err.message : "Couldn't load live weather.";
      setError(message);
      const current = snapshotRef.current;
      if (current && sameLocation(current.location, target)) {
        setStatus("ready");
      } else {
        setStatus("error");
      }
    } finally {
      if (requestId === requestIdRef.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!autoLoad) return;
    let cancelled = false;

    const start = async () => {
      if (!initial.hadSaved) {
        const permission = await geolocationPermissionState();
        if (cancelled) return;
        if (permission === "granted") {
          try {
            const geo = await requestGeolocation();
            if (cancelled) return;
            setLocationState(geo);
            saveLocation(geo);
            void load(geo);
            return;
          } catch {
            // Permission was granted but the lookup failed; fall back to the default location.
          }
        }
      }
      if (cancelled) return;
      void load(locationRef.current);
    };

    void start();

    return () => {
      cancelled = true;
      requestIdRef.current += 1;
      abortRef.current?.abort();
    };
    // Only run once on mount; location changes are driven through the callbacks below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = useCallback(() => {
    void load(locationRef.current);
  }, [load]);

  const setLocation = useCallback(
    (loc: GeoLocation) => {
      const next: GeoLocation = {
        lat: loc.lat,
        lon: loc.lon,
        label: loc.label?.trim() ? loc.label.trim() : coordsLabel(loc.lat, loc.lon),
        source: loc.source,
      };
      setGeoStatus("idle");
      setGeoError(null);
      setLocationState(next);
      saveLocation(next);
      setSnapshot((prev) => (prev && sameLocation(prev.location, next) ? prev : null));
      void load(next);
    },
    [load],
  );

  const useMyLocation = useCallback(async () => {
    setGeoStatus("requesting");
    setGeoError(null);
    try {
      const geo = await requestGeolocation();
      setGeoStatus("idle");
      setLocationState(geo);
      saveLocation(geo);
      setSnapshot((prev) => (prev && sameLocation(prev.location, geo) ? prev : null));
      await load(geo);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Couldn't determine your location. Showing London instead.";
      const denied = /denied|permission/i.test(message);
      setGeoStatus(denied ? "denied" : "unavailable");
      setGeoError(message);
      const fallback = defaultLocationRef.current;
      if (!sameLocation(locationRef.current, fallback)) {
        setLocationState(fallback);
        clearSavedLocation();
        setSnapshot((prev) => (prev && sameLocation(prev.location, fallback) ? prev : null));
        void load(fallback);
      } else if (!snapshotRef.current) {
        void load(fallback);
      }
    }
  }, [load]);

  const clearLocation = useCallback(() => {
    clearSavedLocation();
    setGeoStatus("idle");
    setGeoError(null);
    const fallback = defaultLocationRef.current;
    setLocationState(fallback);
    setSnapshot((prev) => (prev && sameLocation(prev.location, fallback) ? prev : null));
    void load(fallback);
  }, [load]);

  return {
    status,
    snapshot,
    error,
    location,
    usingGeolocation: location.source === "geolocation",
    refreshing,
    geoStatus,
    geoError,
    refresh,
    useMyLocation,
    setLocation,
    clearLocation,
  };
}
