import type { RawBatter, RawPitcher } from '../types/raw';
import type {
  BatterCard,
  BatterPos,
  BatterSimProfile,
  PitcherCard,
  PitcherRole,
  PitcherSimProfile,
  PlayerCard,
  Tier,
} from '../types/player';

export const BATTERS_URL =
  'https://kotowaru6949-debug.github.io/-npb-stats-pawa/data/batters.json';
export const PITCHERS_URL =
  'https://kotowaru6949-debug.github.io/-npb-stats-pawa/data/pitchers.json';

const DB_NAME = 'yakyusim_cache_v1';
const STORE_NAME = 'datasets';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

interface CachedPayload {
  savedAt: number;
  batters: RawBatter[];
  pitchers: RawPitcher[];
}

export interface LoadedDataset {
  batters: BatterCard[];
  pitchers: PitcherCard[];
  allCards: PlayerCard[];
  rawCount: { batters: number; pitchers: number };
  source: 'cache' | 'network' | 'local';
  loadedAt: number;
}

// Baseline modern NPB environment rates (probabilities, 0..1 scale)
export const LG_K_RATE = 0.205;
export const LG_BB_RATE = 0.088;
export const LG_HR_RATE = 0.025;
export const LG_BABIP = 0.292;

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function normalizeName(name: string): string {
  return name.replace(/[\s\u3000]+/g, '').toLowerCase();
}

export function buildBatterSimProfile(raw: RawBatter): BatterSimProfile {
  const pa = Math.max(1, raw.pa);
  const w = raw.is_qual ? Math.max(0.88, pa / (pa + 120)) : pa / (pa + 120);

  const adjOpsPlus = 100 + (raw.ops_plus - 100) * w;
  const adjObpPlus = 100 + (raw.obp_plus - 100) * w;
  const adjAvgPlus = 100 + (raw.avg_plus - 100) * w;
  const adjIsopPlus = 100 + (raw.isop_plus - 100) * w;

  // Convert 0..100 percentages to 0..1 rates with regression toward modern NPB baseline
  const rawK = clamp(raw.k_pct / 100, 0.04, 0.45);
  const rawBb = clamp(raw.bb_pct / 100, 0.015, 0.28);
  const kRate = clamp(LG_K_RATE + (rawK - LG_K_RATE) * w, 0.04, 0.42);
  const bbRate = clamp(
    LG_BB_RATE + (rawBb - LG_BB_RATE) * w + (adjObpPlus - 100) * 0.00045,
    0.02,
    0.26,
  );

  // HR rate driven by era-adjusted ISO+ and actual HR share of extra bases
  const nonHrHits = Math.max(1, raw.h - raw.hr);
  const doubleShare = clamp(raw['2b'] / nonHrHits, 0.04, 0.42);
  const tripleShare = clamp(raw['3b'] / nonHrHits, 0.0, 0.12);
  const rawIsoFromHr = Math.max(0.001, raw.hr * 3 + raw['2b'] + raw['3b'] * 2);
  const hrPowerShare = clamp((raw.hr * 3) / rawIsoFromHr, 0.05, 0.9);
  const hrRate = clamp(
    LG_HR_RATE * (adjIsopPlus / 100) * (0.45 + hrPowerShare * 0.85),
    0.002,
    0.115,
  );

  // Expected BABIP scaled by AVG+, adjusted for K% and HR%
  const expectedAvg = clamp(0.252 * (adjAvgPlus / 100), 0.16, 0.375);
  const bipRate = clamp(1 - kRate - bbRate - hrRate, 0.4, 0.9);
  const impliedHitsNonHr = Math.max(0.08, expectedAvg * (1 - bbRate) - hrRate);
  const babipRate = clamp(impliedHitsNonHr / bipRate, 0.21, 0.39);

  // Baserunning from speed + wSB
  const speedNorm = clamp((raw.speed - 50) / 50, -0.8, 1);
  const sbAttemptRate = clamp(
    0.028 + Math.max(0, speedNorm) * 0.075 + Math.max(0, raw.wsb) * 0.015,
    0.003,
    0.16,
  );
  const sbAttempts = raw.sb + raw.cs;
  const baseSbSucc =
    sbAttempts >= 8 ? raw.sb_pct / 100 : 0.65 + speedNorm * 0.15;
  const sbSuccessRate = clamp(baseSbSucc, 0.45, 0.92);

  return {
    adjOpsPlus,
    adjObpPlus,
    adjAvgPlus,
    adjIsopPlus,
    kRate,
    bbRate,
    hrRate,
    doubleShare,
    tripleShare,
    babipRate,
    sbAttemptRate,
    sbSuccessRate,
    defenseScore: clamp(raw.defense, 1, 99),
    fieldingScore: clamp(raw.fielding, 1, 99),
    speedScore: clamp(raw.speed, 1, 99),
    regressionWeight: w,
  };
}

export function classifyPitcherRole(raw: RawPitcher): PitcherRole {
  const gsRatio = raw.gs / Math.max(1, raw.g);
  if ((gsRatio >= 0.5 && raw.ip >= 50) || raw.gs >= 10) {
    return 'SP';
  }
  if (raw.sv >= 10 || (raw.sv >= 5 && raw.sv >= raw.hld)) {
    return 'CL';
  }
  return 'RP';
}

export function buildPitcherSimProfile(
  raw: RawPitcher,
  naturalRole: PitcherRole,
  derivedKbbPctPlus: number,
): PitcherSimProfile {
  const ip = Math.max(1, raw.ip);
  const isSp = naturalRole === 'SP';
  const denom = isSp ? 50 : 20;
  const minQualW = isSp ? 0.88 : 0.85;
  const w = raw.is_qual ? Math.max(minQualW, ip / (ip + denom)) : ip / (ip + denom);

  const adjFipMinus = 100 + (raw.fip_minus - 100) * w;
  const adjKbbPctPlus = 100 + (derivedKbbPctPlus - 100) * w;
  const adjKPctPlus = 100 + (raw.k_pct_plus - 100) * w;
  const adjBbPctMinus = 100 + (raw.bb_pct_minus - 100) * w;
  const adjHrPctMinus = 100 + (raw.hr_pct_minus - 100) * w;

  // Component rates anchored to modern NPB baseline scaled by era-adjusted plus/minus indices
  const kRate = clamp(LG_K_RATE * (adjKPctPlus / 100), 0.06, 0.44);
  const bbRate = clamp(LG_BB_RATE * (adjBbPctMinus / 100), 0.015, 0.22);
  const hrRate = clamp(LG_HR_RATE * (adjHrPctMinus / 100), 0.004, 0.068);

  // Subtle BABIP adjustment from FIP- and K-BB%+ so pitching dominance is faithfully reflected
  const overallEdge = clamp((100 - adjFipMinus) * 0.6 + (adjKbbPctPlus - 100) * 0.4, -60, 60);
  const babipRate = clamp(LG_BABIP - overallEdge * 0.00055, 0.245, 0.345);

  // Expected outs per SP start from stamina and actual ip/gs
  let targetOuts = 3;
  if (isSp) {
    const actualIpPerGs = raw.gs > 0 ? clamp(raw.ip / raw.gs, 3.5, 8.5) : 5.5;
    const staminaIp = 4.3 + (clamp(raw.stamina, 20, 99) - 20) / 24; // 4.3 .. 7.6
    const blendedIp = clamp(actualIpPerGs * 0.45 + staminaIp * 0.55, 4.2, 7.6);
    targetOuts = Math.round(blendedIp * 3);
  }

  return {
    adjFipMinus,
    adjKbbPctPlus,
    adjKPctPlus,
    adjBbPctMinus,
    adjHrPctMinus,
    kRate,
    bbRate,
    hrRate,
    babipRate,
    targetOuts,
    clutchBonus: naturalRole === 'CL' ? 0.012 : 0,
    regressionWeight: w,
  };
}

function assignTierByPercentile(score: number, p88: number, p62: number, p30: number): Tier {
  if (score >= p88) return 'S';
  if (score >= p62) return 'A';
  if (score >= p30) return 'B';
  return 'C';
}

export function normalizeDataset(
  rawBatters: RawBatter[],
  rawPitchers: RawPitcher[],
  source: LoadedDataset['source'],
): LoadedDataset {
  // Compute mean K-BB% per year+league for derived K-BB%+ (weighted by IP)
  const kbbSum: Record<string, { w: number; sum: number }> = {};
  for (const p of rawPitchers) {
    if (p.ip <= 0) continue;
    const key = `${p.year}_${p.league}`;
    const entry = (kbbSum[key] ??= { w: 0, sum: 0 });
    entry.w += p.ip;
    entry.sum += p.k_bb_pct * p.ip;
  }
  const kbbMean: Record<string, number> = {};
  for (const [k, v] of Object.entries(kbbSum)) {
    kbbMean[k] = v.w > 0 ? v.sum / v.w : 10.5;
  }

  const batters: BatterCard[] = [];
  for (const raw of rawBatters) {
    if (raw.pa < 20) continue;
    const wasTwoWayPitcher = raw.primary_pos === '投';
    if (wasTwoWayPitcher && raw.pa < 100) continue;
    const primaryPos: BatterPos =
      raw.primary_pos === '投' ? '指' : raw.primary_pos;
    const simProfile = buildBatterSimProfile(raw);
    const defPosBonus =
      primaryPos === '捕' || primaryPos === '遊' || primaryPos === '二' ? 1.25 : 1.0;
    const overallScore =
      simProfile.adjOpsPlus * 0.62 +
      raw.meet * 0.28 +
      raw.power * 0.24 +
      raw.speed * 0.14 +
      (primaryPos === '指'
        ? 0
        : (raw.defense * 0.24 + raw.fielding * 0.12) * defPosBonus);
    batters.push({
      kind: 'batter',
      id: `B_${raw.player_url}_${raw.year}_${raw.team}`,
      playerKey: raw.player_url || raw.name,
      year: raw.year,
      league: raw.league,
      team: raw.team,
      name: raw.name,
      normalizedName: normalizeName(raw.name),
      age: raw.age,
      isQual: Boolean(raw.is_qual),
      primaryPos,
      wasTwoWayPitcher,
      overallScore: Math.round(overallScore * 10) / 10,
      tier: 'B',
      raw,
      simProfile,
    });
  }

  const pitchers: PitcherCard[] = [];
  for (const raw of rawPitchers) {
    if (raw.ip < 5 && raw.g < 5) continue;
    const naturalRole = classifyPitcherRole(raw);
    const meanKey = `${raw.year}_${raw.league}`;
    const meanKbb = kbbMean[meanKey] ?? 10.5;
    const derivedKbbPctPlus = Math.round(clamp(100 + (raw.k_bb_pct - meanKbb) * 5, 40, 220) * 10) / 10;
    const simProfile = buildPitcherSimProfile(raw, naturalRole, derivedKbbPctPlus);
    const fipScore = clamp(200 - simProfile.adjFipMinus, 20, 200);
    const overallScore =
      fipScore * 0.55 +
      simProfile.adjKbbPctPlus * 0.35 +
      raw.stuff * 0.25 +
      raw.control * 0.22 +
      (naturalRole === 'SP' ? raw.stamina * 0.22 : 0);
    pitchers.push({
      kind: 'pitcher',
      id: `P_${raw.player_url}_${raw.year}_${raw.team}`,
      playerKey: raw.player_url || raw.name,
      year: raw.year,
      league: raw.league,
      team: raw.team,
      name: raw.name,
      normalizedName: normalizeName(raw.name),
      age: raw.age,
      isQual: Boolean(raw.is_qual),
      naturalRole,
      derivedKbbPctPlus,
      overallScore: Math.round(overallScore * 10) / 10,
      tier: 'B',
      raw,
      simProfile,
    });
  }

  // Compute tier cutoffs separately for batters, SP, and RP/CL
  const assignGroupTiers = (cards: PlayerCard[]) => {
    if (cards.length === 0) return;
    const sorted = cards.map((c) => c.overallScore).sort((a, b) => a - b);
    const p88 = sorted[Math.floor(sorted.length * 0.88)] ?? sorted[sorted.length - 1];
    const p62 = sorted[Math.floor(sorted.length * 0.62)] ?? sorted[sorted.length - 1];
    const p30 = sorted[Math.floor(sorted.length * 0.3)] ?? sorted[0];
    for (const c of cards) {
      c.tier = assignTierByPercentile(c.overallScore, p88, p62, p30);
    }
  };

  assignGroupTiers(batters);
  assignGroupTiers(pitchers.filter((p) => p.naturalRole === 'SP'));
  assignGroupTiers(pitchers.filter((p) => p.naturalRole !== 'SP'));

  return {
    batters,
    pitchers,
    allCards: [...batters, ...pitchers],
    rawCount: { batters: rawBatters.length, pitchers: rawPitchers.length },
    source,
    loadedAt: Date.now(),
  };
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCache(): Promise<CachedPayload | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get('npb_stats');
      req.onsuccess = () => resolve((req.result as CachedPayload) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeCache(payload: CachedPayload): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(payload, 'npb_stats');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadNpbDataset(options?: {
  forceRefresh?: boolean;
  onProgress?: (message: string) => void;
}): Promise<LoadedDataset> {
  const onProgress = options?.onProgress ?? (() => {});

  if (!options?.forceRefresh) {
    onProgress('ローカルキャッシュを確認中...');
    const cached = await readCache();
    if (cached && Date.now() - cached.savedAt < CACHE_TTL_MS) {
      onProgress('キャッシュから選手データを構築中...');
      return normalizeDataset(cached.batters, cached.pitchers, 'cache');
    }
  }

  onProgress('NPB統計データ（野手・投手JSON）を取得中...');
  const [bRes, pRes] = await Promise.all([
    fetch(BATTERS_URL),
    fetch(PITCHERS_URL),
  ]);
  if (!bRes.ok || !pRes.ok) {
    throw new Error(
      `データ取得に失敗しました (batters: ${bRes.status}, pitchers: ${pRes.status})`,
    );
  }
  onProgress('データを解析・指標計算中...');
  const [rawBatters, rawPitchers] = (await Promise.all([
    bRes.json(),
    pRes.json(),
  ])) as [RawBatter[], RawPitcher[]];

  await writeCache({
    savedAt: Date.now(),
    batters: rawBatters,
    pitchers: rawPitchers,
  });

  return normalizeDataset(rawBatters, rawPitchers, 'network');
}
