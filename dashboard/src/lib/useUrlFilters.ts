import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  DEFAULT_TIME_RANGE,
  TIME_RANGE_PRESETS,
  customRange,
  presetRange,
  type TimeRange,
} from "./time";

/** Delay applied to free-text filters before they reach the API. */
export const FILTER_DEBOUNCE_MS = 250;

/** Returns `value` once it has stopped changing for `delayMs`. */
export function useDebouncedValue<T>(value: T, delayMs: number = FILTER_DEBOUNCE_MS): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

const RANGE_KEY = "range";
const FROM_KEY = "from";
const TO_KEY = "to";

function validTimestamp(value: string | null): value is string {
  return value !== null && value !== "" && !Number.isNaN(new Date(value).getTime());
}

/** Reads the time range from URL search params; falls back to the default. */
export function readTimeRange(params: URLSearchParams): TimeRange {
  const preset = params.get(RANGE_KEY);
  if (preset === "custom") {
    const from = params.get(FROM_KEY);
    const to = params.get(TO_KEY);
    if (validTimestamp(from) && validTimestamp(to)) return customRange(from, to);
    return DEFAULT_TIME_RANGE;
  }
  const match = TIME_RANGE_PRESETS.find((entry) => entry.id === preset);
  return match ? presetRange(match.id) : DEFAULT_TIME_RANGE;
}

/** Writes the time range into `params`, omitting it when it is the default. */
export function writeTimeRange(params: URLSearchParams, range: TimeRange): void {
  params.delete(RANGE_KEY);
  params.delete(FROM_KEY);
  params.delete(TO_KEY);
  if (range.preset === "custom") {
    params.set(RANGE_KEY, "custom");
    params.set(FROM_KEY, range.from);
    params.set(TO_KEY, range.to);
  } else if (range.preset !== DEFAULT_TIME_RANGE.preset) {
    params.set(RANGE_KEY, range.preset);
  }
}

/** Sets or removes a param depending on whether the value is empty. */
export function setOrDelete(params: URLSearchParams, key: string, value: string): void {
  if (value === "") params.delete(key);
  else params.set(key, value);
}

/**
 * Filter state stored in the URL query string, so Back navigation and
 * deep links keep the operator's context. Updates replace the current
 * history entry instead of adding one per keystroke.
 */
export function useUrlFilters() {
  const [params, setParams] = useSearchParams();
  const update = useCallback(
    (mutate: (next: URLSearchParams) => void) => {
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          mutate(next);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return { params, update };
}

/** Time range backed by the URL (`?range=7d` or `?range=custom&from=…&to=…`). */
export function useUrlTimeRange(): [TimeRange, (range: TimeRange) => void] {
  const { params, update } = useUrlFilters();
  const preset = params.get(RANGE_KEY);
  const from = params.get(FROM_KEY);
  const to = params.get(TO_KEY);
  const urlRange = useMemo(() => {
    const next = new URLSearchParams();
    if (preset !== null) next.set(RANGE_KEY, preset);
    if (from !== null) next.set(FROM_KEY, from);
    if (to !== null) next.set(TO_KEY, to);
    return readTimeRange(next);
  }, [preset, from, to]);
  // Keep a synchronous mirror so controlled radio inputs flip immediately on
  // click even when React Router defers search-param updates.
  const [prevUrlRange, setPrevUrlRange] = useState<TimeRange>(urlRange);
  const [range, setRangeState] = useState<TimeRange>(urlRange);
  if (prevUrlRange !== urlRange) {
    setPrevUrlRange(urlRange);
    setRangeState(urlRange);
  }
  const setRange = useCallback(
    (next: TimeRange) => {
      setRangeState(next);
      update((p) => writeTimeRange(p, next));
    },
    [update],
  );
  return [range, setRange];
}
