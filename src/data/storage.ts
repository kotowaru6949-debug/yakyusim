import type { PoolFilterConfig, SeasonRecord } from '../types/game';

const HOF_KEY = 'yakyusim_hall_of_fame_v1';
const FILTER_KEY = 'yakyusim_last_filter_v1';
const MAX_HOF = 20;

export function loadHallOfFame(): SeasonRecord[] {
  try {
    const raw = localStorage.getItem(HOF_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveHallOfFameEntry(entry: SeasonRecord): SeasonRecord[] {
  const existing = loadHallOfFame().filter((e) => e.id !== entry.id);
  const next = [entry, ...existing].slice(0, MAX_HOF);
  try {
    localStorage.setItem(HOF_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function clearHallOfFame(): void {
  try {
    localStorage.removeItem(HOF_KEY);
  } catch {
    // ignore
  }
}

export function loadLastFilter(): Partial<PoolFilterConfig> | null {
  try {
    const raw = localStorage.getItem(FILTER_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<PoolFilterConfig>;
  } catch {
    return null;
  }
}

export function saveLastFilter(filter: PoolFilterConfig): void {
  try {
    localStorage.setItem(FILTER_KEY, JSON.stringify(filter));
  } catch {
    // ignore
  }
}

const MAX_YEAR_KEY = 'yakyusim_last_max_year_v1';

export function loadLastKnownMaxYear(): number | null {
  try {
    const raw = localStorage.getItem(MAX_YEAR_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function saveLastKnownMaxYear(year: number): void {
  try {
    localStorage.setItem(MAX_YEAR_KEY, String(year));
  } catch {
    // ignore
  }
}
