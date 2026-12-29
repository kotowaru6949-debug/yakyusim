import type {
  BatterCard,
  FieldPos,
  PitcherCard,
  PlayerCard,
  Tier,
} from '../types/player';
import type { GameConfig, PoolFilterConfig, TeamSetup } from '../types/game';
import { getTeamsForFranchise, resolveAllowedTeams } from '../data/teams';

export interface RequirementCheck {
  key: string;
  label: string;
  available: number;
  needed: number;
  recommended: number;
  status: 'ok' | 'tight' | 'insufficient';
}

export interface PoolAvailability {
  totalBatters: number;
  totalPitchers: number;
  uniqueTotal: number;
  overallStatus: 'ok' | 'tight' | 'insufficient';
  requirements: RequirementCheck[];
  teamChecks?: {
    teamId: string;
    teamName: string;
    status: 'ok' | 'tight' | 'insufficient';
    uniqueTotal: number;
    shortages: string[];
  }[];
  suggestions: {
    id: 'allow_dup' | 'use_lineages' | 'relax_thresholds' | 'disable_qual_only' | 'merge_kintetsu';
    label: string;
    description: string;
  }[];
}

export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: T[], rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function filterCardsByRules(
  allCards: PlayerCard[],
  filter: PoolFilterConfig,
  teamOverride?: Set<string> | null,
): PlayerCard[] {
  const allowedTeams = teamOverride !== undefined ? teamOverride : resolveAllowedTeams(filter);
  const leagueSet = filter.leagues.length > 0 ? new Set(filter.leagues) : null;
  const minPa = filter.relaxedThresholds ? 40 : 100;
  const minIp = filter.relaxedThresholds ? 8 : 15;
  const minG = filter.relaxedThresholds ? 8 : 15;

  return allCards.filter((card) => {
    if (card.year < filter.yearStart || card.year > filter.yearEnd) return false;
    if (allowedTeams) {
      if (!allowedTeams.has(card.team)) return false;
    } else if (leagueSet && !leagueSet.has(card.league)) {
      return false;
    }
    if (filter.qualifiedOnly && !card.isQual) return false;
    if (card.kind === 'batter') {
      if (!filter.qualifiedOnly && card.raw.pa < minPa) return false;
    } else {
      if (!filter.qualifiedOnly && card.raw.ip < minIp && card.raw.g < minG) return false;
    }
    return true;
  });
}

function getTeamAllowedSet(team: TeamSetup, filter: PoolFilterConfig): Set<string> | null {
  if (filter.useLineages) {
    if (!team.assignedFranchiseId) return null;
    return new Set(getTeamsForFranchise(team.assignedFranchiseId, filter.mergeKintetsu));
  }
  if (team.assignedExactTeams.length === 0) return null;
  return new Set(team.assignedExactTeams);
}

function countUniqueByKey(cards: PlayerCard[], noDup: boolean): number {
  if (!noDup) return cards.length;
  return new Set(cards.map((c) => c.playerKey)).size;
}

function deduplicateBestPerPlayer(cards: PlayerCard[], rng: () => number): PlayerCard[] {
  // Group by playerKey and randomly pick one of their top seasons to keep roguelike variety
  const byKey = new Map<string, PlayerCard[]>();
  for (const c of cards) {
    const list = byKey.get(c.playerKey);
    if (list) list.push(c);
    else byKey.set(c.playerKey, [c]);
  }
  const picked: PlayerCard[] = [];
  for (const list of byKey.values()) {
    if (list.length === 1) {
      picked.push(list[0]);
      continue;
    }
    const sorted = [...list].sort((a, b) => b.overallScore - a.overallScore);
    const windowSize = Math.min(sorted.length, 3);
    const idx = Math.floor(rng() * windowSize);
    picked.push(sorted[idx]);
  }
  return picked;
}

function checkBucket(
  key: string,
  label: string,
  available: number,
  needed: number,
  recommended: number,
): RequirementCheck {
  const status =
    available < needed ? 'insufficient' : available < recommended ? 'tight' : 'ok';
  return { key, label, available, needed, recommended, status };
}

function buildRequirementChecks(
  filtered: PlayerCard[],
  teamCount: number,
  noDup: boolean,
): RequirementCheck[] {
  const batters = filtered.filter((c): c is BatterCard => c.kind === 'batter');
  const pitchers = filtered.filter((c): c is PitcherCard => c.kind === 'pitcher');

  const posCount = (pos: FieldPos) =>
    countUniqueByKey(batters.filter((b) => b.primaryPos === pos), noDup);
  const spCount = countUniqueByKey(
    pitchers.filter((p) => p.naturalRole === 'SP'),
    noDup,
  );
  const rpCount = countUniqueByKey(
    pitchers.filter((p) => p.naturalRole !== 'SP'),
    noDup,
  );
  const clCount = countUniqueByKey(
    pitchers.filter((p) => p.naturalRole === 'CL'),
    noDup,
  );
  const batterTotal = countUniqueByKey(batters, noDup);

  return [
    checkBucket('捕', '捕手', posCount('捕'), teamCount * 1, Math.ceil(teamCount * 1.6)),
    checkBucket('一', '一塁', posCount('一'), teamCount * 1, Math.ceil(teamCount * 1.6)),
    checkBucket('二', '二塁', posCount('二'), teamCount * 1, Math.ceil(teamCount * 1.6)),
    checkBucket('三', '三塁', posCount('三'), teamCount * 1, Math.ceil(teamCount * 1.6)),
    checkBucket('遊', '遊撃', posCount('遊'), teamCount * 1, Math.ceil(teamCount * 1.6)),
    checkBucket('外', '外野', posCount('外'), teamCount * 3, Math.ceil(teamCount * 4.5)),
    checkBucket('BAT', '野手計', batterTotal, teamCount * 9, Math.ceil(teamCount * 13)),
    checkBucket('SP', '先発', spCount, teamCount * 6, Math.ceil(teamCount * 9)),
    checkBucket('RP', '救援計', rpCount, teamCount * 5, Math.ceil(teamCount * 8)),
    checkBucket('CL', '抑え適性', clCount, 0, Math.ceil(teamCount * 1)),
  ];
}

export function evaluatePoolAvailability(
  allCards: PlayerCard[],
  config: GameConfig,
): PoolAvailability {
  const { filter, teams } = config;
  const activeTeams = teams.slice(0, config.leagueSize);

  const suggestions: PoolAvailability['suggestions'] = [];
  const addSuggestions = (status: 'ok' | 'tight' | 'insufficient') => {
    if (status === 'ok') return;
    if (filter.qualifiedOnly) {
      suggestions.push({
        id: 'disable_qual_only',
        label: '規定到達者のみを解除',
        description: '準規定の野手・リリーフも候補に含めます',
      });
    }
    if (filter.noDuplicatePlayer) {
      suggestions.push({
        id: 'allow_dup',
        label: '同一選手の別年度重複を許可',
        description: '同じ選手の複数年度カードを別個体として使えるようにします',
      });
    }
    if (!filter.useLineages) {
      suggestions.push({
        id: 'use_lineages',
        label: '前身球団（系譜）を含める',
        description: '南海・ダイエー・阪急などの系譜でまとめて抽出します',
      });
    }
    if (!filter.relaxedThresholds) {
      suggestions.push({
        id: 'relax_thresholds',
        label: '出場数の下限を自動緩和',
        description: '打席40以上・投球回8以上（または登板8以上）まで広げます',
      });
    }
    if (filter.useLineages && !filter.mergeKintetsu) {
      suggestions.push({
        id: 'merge_kintetsu',
        label: '近鉄をオリックス系譜に含める',
        description: 'オリックス系譜の候補層を拡充します',
      });
    }
  };

  if (filter.mode === 'per_team') {
    const teamChecks = activeTeams.map((t) => {
      const teamSet = getTeamAllowedSet(t, filter);
      const filtered = filterCardsByRules(allCards, filter, teamSet);
      const reqs = buildRequirementChecks(filtered, 1, filter.noDuplicatePlayer);
      const shortages = reqs
        .filter((r) => r.status === 'insufficient')
        .map((r) => `${r.label}(${r.available}/${r.needed})`);
      const hasTight = reqs.some((r) => r.status === 'tight');
      const status: 'ok' | 'tight' | 'insufficient' =
        shortages.length > 0 ? 'insufficient' : hasTight ? 'tight' : 'ok';
      return {
        teamId: t.id,
        teamName: t.name,
        status,
        uniqueTotal: countUniqueByKey(filtered, filter.noDuplicatePlayer),
        shortages,
      };
    });

    const firstFiltered = filterCardsByRules(allCards, filter, getTeamAllowedSet(activeTeams[0], filter));
    const overallStatus = teamChecks.some((c) => c.status === 'insufficient')
      ? 'insufficient'
      : teamChecks.some((c) => c.status === 'tight')
        ? 'tight'
        : 'ok';
    addSuggestions(overallStatus);

    return {
      totalBatters: teamChecks.reduce((acc, c) => acc + c.uniqueTotal, 0),
      totalPitchers: 0,
      uniqueTotal: teamChecks.reduce((acc, c) => acc + c.uniqueTotal, 0),
      overallStatus,
      requirements: buildRequirementChecks(firstFiltered, 1, filter.noDuplicatePlayer),
      teamChecks,
      suggestions,
    };
  }

  const filtered = filterCardsByRules(allCards, filter);
  const requirements = buildRequirementChecks(
    filtered,
    activeTeams.length,
    filter.noDuplicatePlayer,
  );
  const overallStatus: 'ok' | 'tight' | 'insufficient' = requirements.some(
    (r) => r.status === 'insufficient',
  )
    ? 'insufficient'
    : requirements.some((r) => r.status === 'tight')
      ? 'tight'
      : 'ok';
  addSuggestions(overallStatus);

  return {
    totalBatters: filtered.filter((c) => c.kind === 'batter').length,
    totalPitchers: filtered.filter((c) => c.kind === 'pitcher').length,
    uniqueTotal: countUniqueByKey(filtered, filter.noDuplicatePlayer),
    overallStatus,
    requirements,
    suggestions,
  };
}

function pickStratified(
  candidates: PlayerCard[],
  targetCount: number,
  rng: () => number,
  alreadySelectedIds: Set<string>,
  alreadySelectedKeys: Set<string>,
  avoidDupKeys: boolean,
): PlayerCard[] {
  const usable = candidates.filter((c) => {
    if (alreadySelectedIds.has(c.id)) return false;
    if (avoidDupKeys && alreadySelectedKeys.has(c.playerKey)) return false;
    return true;
  });
  if (usable.length <= targetCount) {
    for (const c of usable) {
      alreadySelectedIds.add(c.id);
      if (avoidDupKeys) alreadySelectedKeys.add(c.playerKey);
    }
    return usable;
  }

  const byTier: Record<Tier, PlayerCard[]> = { S: [], A: [], B: [], C: [] };
  for (const c of usable) byTier[c.tier].push(c);

  const weights: Record<Tier, number> = { S: 0.22, A: 0.30, B: 0.28, C: 0.20 };
  const picked: PlayerCard[] = [];
  const tierOrder: Tier[] = ['S', 'A', 'B', 'C'];

  for (const tier of tierOrder) {
    const quota = Math.max(
      tier === 'S' && targetCount >= 3 ? 1 : 0,
      Math.round(targetCount * weights[tier]),
    );
    const pool = shuffle(byTier[tier], rng);
    for (const c of pool) {
      if (picked.length >= targetCount) break;
      if (picked.filter((x) => x.tier === tier).length >= quota) break;
      picked.push(c);
      alreadySelectedIds.add(c.id);
      if (avoidDupKeys) alreadySelectedKeys.add(c.playerKey);
    }
  }

  // Fill remaining slots from unused candidates randomly
  const remaining = shuffle(
    usable.filter((c) => !alreadySelectedIds.has(c.id)),
    rng,
  );
  for (const c of remaining) {
    if (picked.length >= targetCount) break;
    picked.push(c);
    alreadySelectedIds.add(c.id);
    if (avoidDupKeys) alreadySelectedKeys.add(c.playerKey);
  }
  return picked;
}

function buildSlottedPool(
  rawPool: PlayerCard[],
  teamCount: number,
  targetTotal: number,
  noDup: boolean,
  rng: () => number,
): PlayerCard[] {
  const working = noDup ? deduplicateBestPerPlayer(rawPool, rng) : [...rawPool];
  const selectedIds = new Set<string>();
  const selectedKeys = new Set<string>();
  const result: PlayerCard[] = [];

  const batters = working.filter((c): c is BatterCard => c.kind === 'batter');
  const pitchers = working.filter((c): c is PitcherCard => c.kind === 'pitcher');

  // Strict positional minimums scaled so drafting never deadlocks
  const fieldTargets: [FieldPos, number][] = [
    ['捕', Math.ceil(teamCount * 1.75)],
    ['一', Math.ceil(teamCount * 1.75)],
    ['二', Math.ceil(teamCount * 1.75)],
    ['三', Math.ceil(teamCount * 1.75)],
    ['遊', Math.ceil(teamCount * 1.75)],
    ['外', Math.ceil(teamCount * 4.75)],
  ];

  const grab = (list: PlayerCard[], count: number) => {
    const chosen = pickStratified(
      list,
      count,
      rng,
      selectedIds,
      selectedKeys,
      noDup,
    );
    result.push(...chosen);
  };

  for (const [pos, count] of fieldTargets) {
    grab(
      batters.filter((b) => b.primaryPos === pos),
      count,
    );
  }

  // DH / extra batters
  const desiredBatters = Math.max(
    teamCount * 11,
    Math.round(targetTotal * 0.46),
  );
  const currentBatters = result.filter((c) => c.kind === 'batter').length;
  if (desiredBatters > currentBatters) {
    grab(batters, desiredBatters - currentBatters);
  }

  // Starting pitchers
  grab(
    pitchers.filter((p) => p.naturalRole === 'SP'),
    Math.ceil(teamCount * 8.2),
  );

  // Closers first to guarantee clutch arms exist
  grab(
    pitchers.filter((p) => p.naturalRole === 'CL'),
    Math.max(teamCount * 2, Math.ceil(teamCount * 2.5)),
  );

  // Relievers
  grab(
    pitchers.filter((p) => p.naturalRole === 'RP'),
    Math.ceil(teamCount * 5.8),
  );

  // Top up to targetTotal if still short
  const remainingSlots = targetTotal - result.length;
  if (remainingSlots > 0) {
    grab(working, remainingSlots);
  }

  // If noDup left a hard shortage (rare edge case), top up ignoring playerKey dedup
  const checkShortage = (predicate: (c: PlayerCard) => boolean, minNeed: number) => {
    const have = result.filter(predicate).length;
    if (have >= minNeed) return;
    const extras = pickStratified(
      rawPool.filter(predicate),
      minNeed - have,
      rng,
      selectedIds,
      selectedKeys,
      false,
    );
    result.push(...extras);
  };

  checkShortage((c) => c.kind === 'batter' && c.primaryPos === '捕', teamCount);
  checkShortage((c) => c.kind === 'batter' && c.primaryPos === '一', teamCount);
  checkShortage((c) => c.kind === 'batter' && c.primaryPos === '二', teamCount);
  checkShortage((c) => c.kind === 'batter' && c.primaryPos === '三', teamCount);
  checkShortage((c) => c.kind === 'batter' && c.primaryPos === '遊', teamCount);
  checkShortage((c) => c.kind === 'batter' && c.primaryPos === '外', teamCount * 3);
  checkShortage((c) => c.kind === 'batter', teamCount * 9);
  checkShortage((c) => c.kind === 'pitcher' && c.naturalRole === 'SP', teamCount * 6);
  checkShortage((c) => c.kind === 'pitcher' && c.naturalRole !== 'SP', teamCount * 5);

  return result.sort((a, b) => b.overallScore - a.overallScore);
}

export function generateDraftPools(
  allCards: PlayerCard[],
  config: GameConfig,
  seed = Date.now(),
): {
  sharedPool: PlayerCard[];
  perTeamPools: Record<string, PlayerCard[]>;
} {
  const rng = createSeededRng(seed);
  const activeTeams = config.teams.slice(0, config.leagueSize);

  if (config.filter.mode === 'per_team') {
    const perTeamPools: Record<string, PlayerCard[]> = {};
    for (const team of activeTeams) {
      const teamSet = getTeamAllowedSet(team, config.filter);
      const filtered = filterCardsByRules(allCards, config.filter, teamSet);
      perTeamPools[team.id] = buildSlottedPool(
        filtered,
        1,
        Math.max(36, config.filter.perTeamPoolSize),
        config.filter.noDuplicatePlayer,
        rng,
      );
    }
    return { sharedPool: [], perTeamPools };
  }

  const filtered = filterCardsByRules(allCards, config.filter);
  const targetTotal = Math.max(
    activeTeams.length * 24,
    activeTeams.length * config.filter.sharedPoolMultiplier,
  );
  const sharedPool = buildSlottedPool(
    filtered,
    activeTeams.length,
    targetTotal,
    config.filter.noDuplicatePlayer,
    rng,
  );
  return { sharedPool, perTeamPools: {} };
}
