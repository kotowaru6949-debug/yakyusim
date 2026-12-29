import type {
  BatterSeasonStats,
  ForeignDraftEvent,
  ForeignDraftPick,
  PitcherSeasonStats,
  PoolFilterConfig,
  SeasonState,
  TeamRoster,
  TransactionLog,
} from '../types/game';
import {
  ALL_SLOTS,
  type BatterCard,
  type PitcherCard,
  type PlayerCard,
  type RosterSlotKey,
} from '../types/player';
import { resolveAllowedTeams } from '../data/teams';
import { createSeededRng, shuffle } from './poolGenerator';
import { getStandings } from './simEngine';

export const TRADE_DEADLINE_DAY = 100;
export const FOREIGN_DRAFT_CHECKPOINTS = [50, 95] as const;
export const MAX_TRADES_PER_TEAM = 3;
export const MAX_FOREIGN_SIGNS_PER_TEAM = 2;
export const FOREIGN_MARKET_SIZE = 6;

const FOREIGN_NAME_PATTERN = /^[A-Za-z.\s\u3000ァ-ヶー・ヴ-]+$/;

export function isForeignPlayer(card: PlayerCard): boolean {
  return FOREIGN_NAME_PATTERN.test(card.name.trim());
}

export function isDeadlineOpen(season: SeasonState): boolean {
  return !season.isComplete && season.nextDayIndex < season.tradeDeadlineDay;
}

export function canPlaceCardInSlot(
  card: PlayerCard,
  slot: RosterSlotKey,
): boolean {
  if (card.kind === 'batter') {
    if (slot === 'DH') return true;
    if (slot === 'C') return card.primaryPos === '捕';
    if (slot === '1B') return card.primaryPos === '一';
    if (slot === '2B') return card.primaryPos === '二';
    if (slot === '3B') return card.primaryPos === '三';
    if (slot === 'SS') return card.primaryPos === '遊';
    if (slot === 'OF1' || slot === 'OF2' || slot === 'OF3') {
      return card.primaryPos === '外';
    }
    return false;
  }

  // Pitcher
  if (slot.startsWith('SP')) return card.naturalRole === 'SP';
  if (slot.startsWith('RP') || slot === 'CL') {
    return card.naturalRole === 'RP' || card.naturalRole === 'CL';
  }
  return false;
}

export function getReplaceableSlotsForCard(
  team: TeamRoster,
  card: PlayerCard,
): RosterSlotKey[] {
  return ALL_SLOTS.filter((slot) => canPlaceCardInSlot(card, slot) && Boolean(team.slots[slot]));
}

export function canSwapSlots(
  teamA: TeamRoster,
  slotA: RosterSlotKey,
  teamB: TeamRoster,
  slotB: RosterSlotKey,
): boolean {
  const cardA = teamA.slots[slotA];
  const cardB = teamB.slots[slotB];
  if (!cardA || !cardB) return false;
  return canPlaceCardInSlot(cardB, slotA) && canPlaceCardInSlot(cardA, slotB);
}

export function getCompatibleSlotsOnTeam(
  sourceTeam: TeamRoster,
  sourceSlot: RosterSlotKey,
  targetTeam: TeamRoster,
): RosterSlotKey[] {
  return ALL_SLOTS.filter((targetSlot) =>
    canSwapSlots(sourceTeam, sourceSlot, targetTeam, targetSlot),
  );
}

function getForeignPool(
  allCards: PlayerCard[],
  filter: PoolFilterConfig | undefined,
  usedCardIds: Record<string, boolean>,
  usedPlayerKeys: Record<string, boolean>,
  excludeIds: Set<string>,
): PlayerCard[] {
  const isAvailable = (c: PlayerCard) => {
    if (!isForeignPlayer(c)) return false;
    if (usedCardIds[c.id] || excludeIds.has(c.id)) return false;
    if (filter?.noDuplicatePlayer && usedPlayerKeys[c.playerKey]) return false;
    return true;
  };

  const allowedTeams = filter ? resolveAllowedTeams(filter) : null;
  const leagueSet = filter && filter.leagues.length > 0 ? new Set(filter.leagues) : null;

  // Tier 1: strict match (year + league/team)
  if (filter) {
    const strict = allCards.filter((c) => {
      if (!isAvailable(c)) return false;
      if (c.year < filter.yearStart || c.year > filter.yearEnd) return false;
      if (leagueSet && filter.mode === 'shared' && !leagueSet.has(c.league)) return false;
      if (allowedTeams && filter.mode === 'shared' && !allowedTeams.has(c.team)) return false;
      return true;
    });
    if (strict.length >= FOREIGN_MARKET_SIZE) return strict;

    // Tier 2: same year range, all NPB teams
    const yearMatch = allCards.filter((c) => {
      if (!isAvailable(c)) return false;
      return c.year >= filter.yearStart && c.year <= filter.yearEnd;
    });
    if (yearMatch.length >= FOREIGN_MARKET_SIZE) return yearMatch;
  }

  // Tier 3: all available foreign players across dataset
  return allCards.filter(isAvailable);
}

function pickWeightedForeign(
  candidates: PlayerCard[],
  count: number,
  rng: () => number,
  pickedIds: Set<string>,
  pickedKeys: Set<string>,
  noDup: boolean,
): PlayerCard[] {
  const usable = candidates.filter((c) => {
    if (pickedIds.has(c.id)) return false;
    if (noDup && pickedKeys.has(c.playerKey)) return false;
    return true;
  });

  // Weight toward exciting A/B players with ~20% S-tier jackpot feel
  const sTier = shuffle(usable.filter((c) => c.tier === 'S'), rng);
  const aTier = shuffle(usable.filter((c) => c.tier === 'A'), rng);
  const bTier = shuffle(usable.filter((c) => c.tier === 'B'), rng);
  const cTier = shuffle(usable.filter((c) => c.tier === 'C'), rng);

  const out: PlayerCard[] = [];
  const take = (card: PlayerCard | undefined) => {
    if (!card || out.length >= count) return;
    if (pickedIds.has(card.id)) return;
    if (noDup && pickedKeys.has(card.playerKey)) return;
    out.push(card);
    pickedIds.add(card.id);
    if (noDup) pickedKeys.add(card.playerKey);
  };

  for (let i = 0; i < count; i++) {
    const r = rng();
    if (r < 0.2 && sTier.length > 0) take(sTier.shift());
    else if (r < 0.6 && aTier.length > 0) take(aTier.shift());
    else if (r < 0.88 && bTier.length > 0) take(bTier.shift());
    else if (cTier.length > 0) take(cTier.shift());
    else take(aTier.shift() ?? bTier.shift() ?? sTier.shift() ?? cTier.shift());
  }

  // Fallback fill
  for (const c of shuffle(usable, rng)) {
    if (out.length >= count) break;
    take(c);
  }
  return out;
}

export function generateForeignMarket(
  allCards: PlayerCard[],
  filter: PoolFilterConfig | undefined,
  usedCardIds: Record<string, boolean>,
  usedPlayerKeys: Record<string, boolean>,
  rng: () => number = Math.random,
  excludeIds: Set<string> = new Set(),
  size = FOREIGN_MARKET_SIZE,
): PlayerCard[] {
  const pool = getForeignPool(allCards, filter, usedCardIds, usedPlayerKeys, excludeIds);
  const noDup = Boolean(filter?.noDuplicatePlayer);
  const pickedIds = new Set<string>();
  const pickedKeys = new Set<string>();
  const market: PlayerCard[] = [];

  if (size === 1) {
    return pickWeightedForeign(pool, 1, rng, pickedIds, pickedKeys, noDup);
  }

  const batters = pool.filter((c) => c.kind === 'batter');
  const sps = pool.filter((c) => c.kind === 'pitcher' && c.naturalRole === 'SP');
  const rps = pool.filter((c) => c.kind === 'pitcher' && c.naturalRole !== 'SP');

  market.push(...pickWeightedForeign(batters, 2, rng, pickedIds, pickedKeys, noDup));
  market.push(...pickWeightedForeign(sps, 2, rng, pickedIds, pickedKeys, noDup));
  market.push(...pickWeightedForeign(rps, 2, rng, pickedIds, pickedKeys, noDup));

  if (market.length < size) {
    market.push(
      ...pickWeightedForeign(pool, size - market.length, rng, pickedIds, pickedKeys, noDup),
    );
  }

  return market.slice(0, size);
}

export function refreshForeignMarket(
  season: SeasonState,
  allCards: PlayerCard[],
  filter: PoolFilterConfig | undefined,
  seed = Date.now(),
): SeasonState {
  const rng = createSeededRng(seed);
  const prevIds = new Set(season.foreignMarket.map((c) => c.id));
  const nextMarket = generateForeignMarket(
    allCards,
    filter,
    season.usedCardIds,
    season.usedPlayerKeys,
    rng,
    prevIds,
  );
  return {
    ...season,
    foreignScoutRerolls: season.foreignScoutRerolls + 1,
    foreignMarket:
      nextMarket.length > 0
        ? nextMarket
        : generateForeignMarket(
            allCards,
            filter,
            season.usedCardIds,
            season.usedPlayerKeys,
            rng,
          ),
  };
}

export interface TradeEvaluation {
  accepted: boolean;
  scoreDiff: number; // incoming - outgoing (with need bonus)
  verdict: 'accept' | 'close' | 'reject';
  reason: string;
}

function getDynamicPlayerValue(season: SeasonState, card: PlayerCard): number {
  let base = card.overallScore * 0.72;
  if (card.kind === 'batter') {
    const s = season.batterStats[card.id];
    if (s && s.pa >= 30) {
      base += (s.ops - 0.72) * 85;
    }
  } else {
    const s = season.pitcherStats[card.id];
    if (s && s.outs >= 30) {
      base += (3.8 - s.era) * 9;
    }
  }
  return base;
}

export function evaluateCpuTrade(
  season: SeasonState,
  proposerTeamId: string,
  proposerSlot: RosterSlotKey,
  cpuTeamId: string,
  cpuSlot: RosterSlotKey,
): TradeEvaluation {
  const proposer = season.teams.find((t) => t.teamId === proposerTeamId);
  const cpu = season.teams.find((t) => t.teamId === cpuTeamId);
  if (!proposer || !cpu) {
    return {
      accepted: false,
      scoreDiff: -999,
      verdict: 'reject',
      reason: 'チームが見つかりません',
    };
  }
  const incoming = proposer.slots[proposerSlot];
  const outgoing = cpu.slots[cpuSlot];
  if (!incoming || !outgoing) {
    return {
      accepted: false,
      scoreDiff: -999,
      verdict: 'reject',
      reason: '対象選手が見つかりません',
    };
  }
  if (!canSwapSlots(proposer, proposerSlot, cpu, cpuSlot)) {
    return {
      accepted: false,
      scoreDiff: -999,
      verdict: 'reject',
      reason: '守備位置・役割が一致しないため成立しません',
    };
  }

  let incomingVal = getDynamicPlayerValue(season, incoming);
  const outgoingVal = getDynamicPlayerValue(season, outgoing);

  // Need bonus based on current standings
  const standings = getStandings(season);
  const cpuStanding = standings.find((s) => s.teamId === cpuTeamId);
  if (cpuStanding && standings.length > 0) {
    const avgEra = standings.reduce((s, r) => s + r.era, 0) / standings.length;
    const avgBat = standings.reduce((s, r) => s + r.avg, 0) / standings.length;
    if (incoming.kind === 'pitcher' && cpuStanding.era > avgEra + 0.3) {
      incomingVal += 8;
    } else if (incoming.kind === 'batter' && cpuStanding.avg < avgBat - 0.012) {
      incomingVal += 8;
    }
  }

  const diff = Math.round((incomingVal - outgoingVal) * 10) / 10;
  if (diff >= -6) {
    return {
      accepted: true,
      scoreDiff: diff,
      verdict: 'accept',
      reason:
        diff >= 6
          ? '戦力アップになるため喜んで承諾します！'
          : '双方にメリットがあり妥当な条件です。',
    };
  }
  if (diff >= -16) {
    return {
      accepted: false,
      scoreDiff: diff,
      verdict: 'close',
      reason: 'あと一歩…もう少し実績・調子の良い選手を提示してください。',
    };
  }
  return {
    accepted: false,
    scoreDiff: diff,
    verdict: 'reject',
    reason: '主力放出に見合う対価が不足しています。',
  };
}

function getPitcherRoleLabel(team: TeamRoster, slot: RosterSlotKey): string {
  if (slot === team.closerSlot) return '抑え';
  if (slot.startsWith('SP')) return '先発';
  return '中継ぎ';
}

export function executeTrade(
  season: SeasonState,
  teamAId: string,
  slotA: RosterSlotKey,
  teamBId: string,
  slotB: RosterSlotKey,
): SeasonState | { error: string } {
  if (!isDeadlineOpen(season)) {
    return { error: `トレード期限（Day ${season.tradeDeadlineDay}）を過ぎています` };
  }
  if (teamAId === teamBId) {
    return { error: '同じチーム同士ではトレードできません' };
  }
  if ((season.tradesUsed[teamAId] ?? 0) >= MAX_TRADES_PER_TEAM) {
    return { error: `トレード上限（${MAX_TRADES_PER_TEAM}回）に達しています` };
  }
  if ((season.tradesUsed[teamBId] ?? 0) >= MAX_TRADES_PER_TEAM) {
    return { error: `相手チームがトレード上限（${MAX_TRADES_PER_TEAM}回）に達しています` };
  }

  const teamA = season.teams.find((t) => t.teamId === teamAId);
  const teamB = season.teams.find((t) => t.teamId === teamBId);
  if (!teamA || !teamB) return { error: '対象チームが見つかりません' };

  const cardA = teamA.slots[slotA];
  const cardB = teamB.slots[slotB];
  if (!cardA || !cardB) return { error: '対象選手が見つかりません' };
  if (!canSwapSlots(teamA, slotA, teamB, slotB)) {
    return { error: '守備位置・投手役割の整合性が取れないため交換できません' };
  }

  const nextTeamA: TeamRoster = {
    ...teamA,
    slots: { ...teamA.slots, [slotA]: cardB },
  };
  const nextTeamB: TeamRoster = {
    ...teamB,
    slots: { ...teamB.slots, [slotB]: cardA },
  };

  const nextBatterStats = { ...season.batterStats };
  const nextPitcherStats = { ...season.pitcherStats };

  const reassignStat = (card: PlayerCard, toTeam: TeamRoster, toSlot: RosterSlotKey) => {
    if (card.kind === 'batter') {
      const prev = nextBatterStats[card.id];
      if (prev) {
        nextBatterStats[card.id] = {
          ...prev,
          teamId: toTeam.teamId,
          teamName: toTeam.teamName,
        };
      }
    } else {
      const prev = nextPitcherStats[card.id];
      if (prev) {
        nextPitcherStats[card.id] = {
          ...prev,
          teamId: toTeam.teamId,
          teamName: toTeam.teamName,
          role: getPitcherRoleLabel(toTeam, toSlot),
        };
      }
    }
  };

  reassignStat(cardA, nextTeamB, slotB);
  reassignStat(cardB, nextTeamA, slotA);

  const summary = `【電撃トレード】${teamA.teamName}（${cardA.name}）⇄ ${teamB.teamName}（${cardB.name}）`;
  const tx: TransactionLog = {
    id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    day: season.nextDayIndex,
    type: 'trade',
    summary,
  };

  return {
    ...season,
    teams: season.teams.map((t) =>
      t.teamId === teamAId ? nextTeamA : t.teamId === teamBId ? nextTeamB : t,
    ),
    batterStats: nextBatterStats,
    pitcherStats: nextPitcherStats,
    tradesUsed: {
      ...season.tradesUsed,
      [teamAId]: (season.tradesUsed[teamAId] ?? 0) + 1,
      [teamBId]: (season.tradesUsed[teamBId] ?? 0) + 1,
    },
    transactions: [tx, ...season.transactions],
    recentHighlights: [
      { day: season.nextDayIndex, text: summary },
      ...season.recentHighlights,
    ].slice(0, 40),
  };
}

function makeEmptyBatterStats(team: TeamRoster, c: BatterCard): BatterSeasonStats {
  return {
    cardId: c.id,
    teamId: team.teamId,
    teamName: team.teamName,
    playerName: c.name,
    year: c.year,
    origTeam: c.team,
    primaryPos: c.primaryPos,
    g: 0,
    pa: 0,
    ab: 0,
    h: 0,
    doubles: 0,
    triples: 0,
    hr: 0,
    bb: 0,
    so: 0,
    r: 0,
    rbi: 0,
    sb: 0,
    cs: 0,
    e: 0,
    savedHits: 0,
    avg: 0,
    obp: 0,
    slg: 0,
    ops: 0,
  };
}

function makeEmptyPitcherStats(
  team: TeamRoster,
  c: PitcherCard,
  slot: RosterSlotKey,
): PitcherSeasonStats {
  return {
    cardId: c.id,
    teamId: team.teamId,
    teamName: team.teamName,
    playerName: c.name,
    year: c.year,
    origTeam: c.team,
    role: getPitcherRoleLabel(team, slot),
    g: 0,
    gs: 0,
    w: 0,
    l: 0,
    sv: 0,
    hld: 0,
    outs: 0,
    ip: 0,
    h: 0,
    hr: 0,
    bb: 0,
    so: 0,
    r: 0,
    er: 0,
    era: 0,
    whip: 0,
    k9: 0,
  };
}

export function signForeignPlayer(
  season: SeasonState,
  teamId: string,
  foreignCard: PlayerCard,
  replaceSlot: RosterSlotKey,
  allCards: PlayerCard[],
  filter: PoolFilterConfig | undefined,
  rng: () => number = Math.random,
): SeasonState | { error: string } {
  if (!isDeadlineOpen(season)) {
    return { error: `補強期限（Day ${season.tradeDeadlineDay}）を過ぎています` };
  }
  if ((season.foreignSignsUsed[teamId] ?? 0) >= MAX_FOREIGN_SIGNS_PER_TEAM) {
    return { error: `助っ人外国人補強上限（${MAX_FOREIGN_SIGNS_PER_TEAM}名）に達しています` };
  }
  const team = season.teams.find((t) => t.teamId === teamId);
  if (!team) return { error: '対象チームが見つかりません' };
  if (!canPlaceCardInSlot(foreignCard, replaceSlot)) {
    return { error: 'そのポジション枠には配置できません' };
  }
  const oldCard = team.slots[replaceSlot];

  const nextTeam: TeamRoster = {
    ...team,
    slots: { ...team.slots, [replaceSlot]: foreignCard },
  };

  const nextBatterStats = { ...season.batterStats };
  const nextPitcherStats = { ...season.pitcherStats };
  const nextRpConsecutive = { ...season.rpConsecutive };

  if (foreignCard.kind === 'batter') {
    nextBatterStats[foreignCard.id] = makeEmptyBatterStats(nextTeam, foreignCard);
  } else {
    nextPitcherStats[foreignCard.id] = makeEmptyPitcherStats(
      nextTeam,
      foreignCard,
      replaceSlot,
    );
    nextRpConsecutive[foreignCard.id] = 0;
  }

  const nextUsedCardIds = { ...season.usedCardIds, [foreignCard.id]: true };
  const nextUsedPlayerKeys = {
    ...season.usedPlayerKeys,
    [foreignCard.playerKey]: true,
  };

  // Replace the signed card in the market with 1 newly scouted player
  const remainingMarket = season.foreignMarket.filter((c) => c.id !== foreignCard.id);
  const excludeIds = new Set(remainingMarket.map((c) => c.id));
  const [replacement] = generateForeignMarket(
    allCards,
    filter,
    nextUsedCardIds,
    nextUsedPlayerKeys,
    rng,
    excludeIds,
    1,
  );
  const nextMarket = replacement ? [...remainingMarket, replacement] : remainingMarket;

  const summary = `【助っ人補強】${team.teamName} が ${foreignCard.name}（${foreignCard.year} ${foreignCard.team}）を緊急獲得！${oldCard ? `（入替: ${oldCard.name}）` : ''}`;
  const tx: TransactionLog = {
    id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    day: season.nextDayIndex,
    type: 'foreign_sign',
    summary,
  };

  return {
    ...season,
    teams: season.teams.map((t) => (t.teamId === teamId ? nextTeam : t)),
    batterStats: nextBatterStats,
    pitcherStats: nextPitcherStats,
    rpConsecutive: nextRpConsecutive,
    usedCardIds: nextUsedCardIds,
    usedPlayerKeys: nextUsedPlayerKeys,
    foreignMarket: nextMarket,
    foreignSignsUsed: {
      ...season.foreignSignsUsed,
      [teamId]: (season.foreignSignsUsed[teamId] ?? 0) + 1,
    },
    transactions: [tx, ...season.transactions],
    recentHighlights: [
      { day: season.nextDayIndex, text: summary },
      ...season.recentHighlights,
    ].slice(0, 40),
  };
}

export function updateInSeasonRoster(
  season: SeasonState,
  updatedRoster: TeamRoster,
): SeasonState {
  const nextPitcherStats = { ...season.pitcherStats };
  for (const s of updatedRoster.rotationOrder) {
    const c = updatedRoster.slots[s];
    if (c && nextPitcherStats[c.id]) {
      nextPitcherStats[c.id] = { ...nextPitcherStats[c.id], role: '先発' };
    }
  }
  for (const s of updatedRoster.bullpenOrder) {
    const c = updatedRoster.slots[s];
    if (c && nextPitcherStats[c.id]) {
      nextPitcherStats[c.id] = { ...nextPitcherStats[c.id], role: '中継ぎ' };
    }
  }
  const closer = updatedRoster.slots[updatedRoster.closerSlot];
  if (closer && nextPitcherStats[closer.id]) {
    nextPitcherStats[closer.id] = { ...nextPitcherStats[closer.id], role: '抑え' };
  }

  return {
    ...season,
    teams: season.teams.map((t) =>
      t.teamId === updatedRoster.teamId ? updatedRoster : t,
    ),
    pitcherStats: nextPitcherStats,
  };
}

// ---------- Forced Mid-Season Foreign Player Draft (Day 50 & Day 95) ----------

export function shouldTriggerForeignDraft(season: SeasonState): number | null {
  if (season.isComplete || season.activeForeignDraft) return null;
  if (
    season.foreignDraftCheckpoints.includes(season.nextDayIndex) &&
    !season.completedForeignDrafts.includes(season.nextDayIndex)
  ) {
    return season.nextDayIndex;
  }
  return null;
}

export function startForeignDraftEvent(
  season: SeasonState,
  allCards: PlayerCard[],
  filter: PoolFilterConfig | undefined,
  rng: () => number = Math.random,
): SeasonState {
  const triggerDay = season.nextDayIndex;
  const eventNumber: 1 | 2 = season.completedForeignDrafts.length === 0 ? 1 : 2;
  const title =
    eventNumber === 1
      ? `第1回 緊急・助っ人外国人ドラフト（Day ${triggerDay}）`
      : `第2回 期限直前・助っ人外国人ドラフト（Day ${triggerDay}）`;

  // Reverse standings order: last place picks 1st!
  const orderTeamIds = [...getStandings(season)].reverse().map((s) => s.teamId);
  const teamCount = season.teams.length;
  const desiredPoolSize = Math.max(12, teamCount * 3);

  const poolCandidates = getForeignPool(
    allCards,
    filter,
    season.usedCardIds,
    season.usedPlayerKeys,
    new Set(),
  );
  const noDup = Boolean(filter?.noDuplicatePlayer);
  const pickedIds = new Set<string>();
  const pickedKeys = new Set<string>();
  const pool: PlayerCard[] = [];

  const batters = poolCandidates.filter((c) => c.kind === 'batter');
  const sps = poolCandidates.filter((c) => c.kind === 'pitcher' && c.naturalRole === 'SP');
  const rps = poolCandidates.filter((c) => c.kind === 'pitcher' && c.naturalRole !== 'SP');

  // Guarantee enough batters, SP, and RP/CL so every team can make a great upgrade
  const perRole = Math.max(3, Math.ceil(desiredPoolSize / 3));
  pool.push(...pickWeightedForeign(batters, perRole, rng, pickedIds, pickedKeys, noDup));
  pool.push(...pickWeightedForeign(sps, perRole, rng, pickedIds, pickedKeys, noDup));
  pool.push(...pickWeightedForeign(rps, perRole, rng, pickedIds, pickedKeys, noDup));
  if (pool.length < desiredPoolSize) {
    pool.push(
      ...pickWeightedForeign(
        poolCandidates,
        desiredPoolSize - pool.length,
        rng,
        pickedIds,
        pickedKeys,
        noDup,
      ),
    );
  }
  pool.sort((a, b) => b.overallScore - a.overallScore);

  const event: ForeignDraftEvent = {
    eventNumber,
    triggerDay,
    title,
    orderTeamIds,
    currentIndex: 0,
    pool,
    picks: [],
  };

  return {
    ...season,
    activeForeignDraft: event,
  };
}

export function pickForeignDraftPlayer(
  season: SeasonState,
  teamId: string,
  cardId: string,
  replaceSlot: RosterSlotKey,
): SeasonState | { error: string } {
  const ev = season.activeForeignDraft;
  if (!ev) return { error: '現在助っ人ドラフトは開催されていません' };
  const expectedTeamId = ev.orderTeamIds[ev.currentIndex];
  if (expectedTeamId !== teamId) {
    return { error: '現在は別のチームの指名ターンです' };
  }
  const team = season.teams.find((t) => t.teamId === teamId);
  if (!team) return { error: '対象チームが見つかりません' };
  const card = ev.pool.find((c) => c.id === cardId);
  if (!card) return { error: '指定された選手は既に指名済みか候補外です' };
  if (!canPlaceCardInSlot(card, replaceSlot)) {
    return { error: 'そのポジション枠には配置できません' };
  }

  const oldCard = team.slots[replaceSlot];
  const nextTeam: TeamRoster = {
    ...team,
    slots: { ...team.slots, [replaceSlot]: card },
  };

  const nextBatterStats = { ...season.batterStats };
  const nextPitcherStats = { ...season.pitcherStats };
  const nextRpConsecutive = { ...season.rpConsecutive };

  if (card.kind === 'batter') {
    nextBatterStats[card.id] = makeEmptyBatterStats(nextTeam, card);
  } else {
    nextPitcherStats[card.id] = makeEmptyPitcherStats(nextTeam, card, replaceSlot);
    nextRpConsecutive[card.id] = 0;
  }

  const pickRecord: ForeignDraftPick = {
    teamId,
    teamName: team.teamName,
    card,
    replaceSlot,
    replacedPlayerName: oldCard?.name ?? '',
  };

  const nextIndex = ev.currentIndex + 1;
  const isEventDone = nextIndex >= ev.orderTeamIds.length;
  const summary = `【助っ人ドラフト${ev.eventNumber === 1 ? '①' : '②'}】${team.teamName} → ${card.name}（${card.year} ${card.team}）獲得${oldCard ? `（入替: ${oldCard.name}）` : ''}`;
  const tx: TransactionLog = {
    id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    day: ev.triggerDay,
    type: 'foreign_sign',
    summary,
  };

  return {
    ...season,
    teams: season.teams.map((t) => (t.teamId === teamId ? nextTeam : t)),
    batterStats: nextBatterStats,
    pitcherStats: nextPitcherStats,
    rpConsecutive: nextRpConsecutive,
    usedCardIds: { ...season.usedCardIds, [card.id]: true },
    usedPlayerKeys: { ...season.usedPlayerKeys, [card.playerKey]: true },
    foreignSignsUsed: {
      ...season.foreignSignsUsed,
      [teamId]: (season.foreignSignsUsed[teamId] ?? 0) + 1,
    },
    transactions: [tx, ...season.transactions],
    recentHighlights: [
      { day: ev.triggerDay, text: summary },
      ...season.recentHighlights,
    ].slice(0, 40),
    activeForeignDraft: isEventDone
      ? null
      : {
          ...ev,
          pool: ev.pool.filter((c) => c.id !== card.id),
          picks: [...ev.picks, pickRecord],
          currentIndex: nextIndex,
        },
    completedForeignDrafts: isEventDone
      ? [...season.completedForeignDrafts, ev.triggerDay]
      : season.completedForeignDrafts,
  };
}

export function chooseBestCpuForeignPick(
  season: SeasonState,
  teamId: string,
): { card: PlayerCard; slot: RosterSlotKey } | null {
  const ev = season.activeForeignDraft;
  if (!ev || ev.pool.length === 0) return null;
  const team = season.teams.find((t) => t.teamId === teamId);
  if (!team) return null;

  let best: { card: PlayerCard; slot: RosterSlotKey; delta: number } | null = null;
  for (const card of ev.pool) {
    const slots = getReplaceableSlotsForCard(team, card);
    for (const slot of slots) {
      const oldCard = team.slots[slot];
      const delta = card.overallScore - (oldCard?.overallScore ?? 0);
      if (!best || delta > best.delta) {
        best = { card, slot, delta };
      }
    }
  }
  return best ? { card: best.card, slot: best.slot } : null;
}

export function runCpuForeignDraftStep(season: SeasonState): SeasonState {
  const ev = season.activeForeignDraft;
  if (!ev) return season;
  const teamId = ev.orderTeamIds[ev.currentIndex];
  const pick = teamId ? chooseBestCpuForeignPick(season, teamId) : null;
  if (!pick) {
    // Graceful skip if no legal foreign player matches remaining slots
    const nextIndex = ev.currentIndex + 1;
    const isDone = nextIndex >= ev.orderTeamIds.length;
    return {
      ...season,
      activeForeignDraft: isDone ? null : { ...ev, currentIndex: nextIndex },
      completedForeignDrafts: isDone
        ? [...season.completedForeignDrafts, ev.triggerDay]
        : season.completedForeignDrafts,
    };
  }
  const result = pickForeignDraftPlayer(season, teamId, pick.card.id, pick.slot);
  return 'error' in result ? season : result;
}

export function autoCompleteForeignDraft(season: SeasonState): SeasonState {
  let curr = season;
  let guard = 0;
  while (curr.activeForeignDraft && guard < 20) {
    guard++;
    curr = runCpuForeignDraftStep(curr);
  }
  return curr;
}
