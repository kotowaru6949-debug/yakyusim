import type {
  DraftPickLog,
  DraftState,
  GameConfig,
  LotteryResult,
  TeamRoster,
} from '../types/game';
import type { PlayerCard, RosterSlotKey } from '../types/player';
import {
  autoBuildLineup,
  chooseCpuPick,
  findOpenSlotForCard,
} from './cpuAi';
import { generateDraftPools } from './poolGenerator';

export const TOTAL_DRAFT_ROUNDS = 20;

export function getPoolForTeam(state: DraftState, teamId: string): PlayerCard[] {
  return state.config.filter.mode === 'per_team'
    ? (state.perTeamPools[teamId] ?? [])
    : state.sharedPool;
}

export function canDraftCard(
  state: DraftState,
  teamId: string,
  card: PlayerCard,
): boolean {
  if (state.takenCardIds[card.id]) return false;
  if (state.config.filter.noDuplicatePlayer) {
    const owners = state.usedPlayerKeys[card.playerKey];
    if (owners && owners.length > 0) {
      // In per_team mode, prevent duplicate playerKey within same team (or globally if shared)
      if (state.config.filter.mode === 'shared' || owners.includes(teamId)) {
        return false;
      }
    }
  }
  const roster = state.rosters[teamId];
  if (!roster) return false;
  return findOpenSlotForCard(roster, card) !== null;
}

export function getLegalCandidatesForTeam(
  state: DraftState,
  teamId: string,
): PlayerCard[] {
  return getPoolForTeam(state, teamId).filter((c) => canDraftCard(state, teamId, c));
}

function buildSnakeOrder(teamIds: string[], round: number): string[] {
  const isReverse = round % 2 === 0;
  return isReverse ? [...teamIds].reverse() : [...teamIds];
}

function assignCardToRoster(
  state: DraftState,
  teamId: string,
  card: PlayerCard,
  slot: RosterSlotKey,
  meta: { wasBid: boolean; wasWonLottery: boolean; wasHazure: boolean },
): DraftState {
  const roster = state.rosters[teamId];
  const updatedRoster: TeamRoster = {
    ...roster,
    slots: { ...roster.slots, [slot]: card },
  };
  const nextKeys = { ...state.usedPlayerKeys };
  const prevOwners = nextKeys[card.playerKey] ?? [];
  nextKeys[card.playerKey] = [...prevOwners, teamId];

  const logEntry: DraftPickLog = {
    round: state.round,
    pickNumber: state.pickLog.length + 1,
    teamId,
    teamName: roster.teamName,
    card,
    slot,
    ...meta,
  };

  return {
    ...state,
    takenCardIds: { ...state.takenCardIds, [card.id]: teamId },
    usedPlayerKeys: nextKeys,
    rosters: { ...state.rosters, [teamId]: updatedRoster },
    pickLog: [...state.pickLog, logEntry],
  };
}

export function createDraftState(
  allCards: PlayerCard[],
  config: GameConfig,
  seed = Date.now(),
): DraftState {
  const activeTeams = config.teams.slice(0, config.leagueSize);
  const { sharedPool, perTeamPools } = generateDraftPools(allCards, config, seed);

  const rosters: Record<string, TeamRoster> = {};
  for (const t of activeTeams) {
    rosters[t.id] = {
      teamId: t.id,
      teamName: t.name,
      isHuman: t.isHuman,
      accentColor: t.accentColor,
      personality: t.personality,
      slots: {},
      battingOrder: [],
      rotationOrder: [],
      bullpenOrder: [],
      closerSlot: 'CL',
    };
  }

  const teamIds = activeTeams.map((t) => t.id);
  const useBids =
    config.enableCompetitiveBids &&
    config.filter.mode === 'shared' &&
    config.competitiveRounds > 0;

  return {
    config: { ...config, teams: activeTeams },
    phase: useBids ? 'bid_select' : 'waiver_pick',
    round: 1,
    totalRounds: TOTAL_DRAFT_ROUNDS,
    sharedPool,
    perTeamPools,
    takenCardIds: {},
    usedPlayerKeys: {},
    rosters,
    pickLog: [],
    rerollsUsed: 0,
    pendingBidTeamIds: useBids ? [...teamIds] : [],
    submittedBids: {},
    bidTurnIndex: 0,
    isHazureBid: false,
    lastReveal: null,
    waiverOrder: useBids ? [] : buildSnakeOrder(teamIds, 1),
    waiverIndex: 0,
  };
}

export function rerollDraftPool(
  state: DraftState,
  allCards: PlayerCard[],
  seed = Date.now(),
): DraftState {
  if (state.pickLog.length > 0) return state;
  if (state.rerollsUsed >= state.config.rerollLimit) return state;
  const { sharedPool, perTeamPools } = generateDraftPools(
    allCards,
    state.config,
    seed,
  );
  return {
    ...state,
    sharedPool,
    perTeamPools,
    submittedBids: {},
    bidTurnIndex: 0,
    rerollsUsed: state.rerollsUsed + 1,
  };
}

export function getActiveTeamId(state: DraftState): string | null {
  if (state.phase === 'bid_select') {
    const humanPending = state.pendingBidTeamIds.filter(
      (id) => state.rosters[id]?.isHuman && !state.submittedBids[id],
    );
    return humanPending[0] ?? null;
  }
  if (state.phase === 'waiver_pick') {
    return state.waiverOrder[state.waiverIndex] ?? null;
  }
  return null;
}

function finalizeRosters(rosters: Record<string, TeamRoster>): Record<string, TeamRoster> {
  const next: Record<string, TeamRoster> = {};
  for (const [id, r] of Object.entries(rosters)) {
    next[id] = autoBuildLineup(r);
  }
  return next;
}

function advanceToNextRound(state: DraftState): DraftState {
  const nextRound = state.round + 1;
  if (nextRound > state.totalRounds) {
    return {
      ...state,
      phase: 'complete',
      lastReveal: null,
      rosters: finalizeRosters(state.rosters),
    };
  }
  const teamIds = state.config.teams.map((t) => t.id);
  const useBids =
    state.config.enableCompetitiveBids &&
    state.config.filter.mode === 'shared' &&
    nextRound <= state.config.competitiveRounds;

  if (useBids) {
    return {
      ...state,
      round: nextRound,
      phase: 'bid_select',
      pendingBidTeamIds: [...teamIds],
      submittedBids: {},
      bidTurnIndex: 0,
      isHazureBid: false,
      lastReveal: null,
    };
  }

  return {
    ...state,
    round: nextRound,
    phase: 'waiver_pick',
    pendingBidTeamIds: [],
    submittedBids: {},
    bidTurnIndex: 0,
    isHazureBid: false,
    lastReveal: null,
    waiverOrder: buildSnakeOrder(teamIds, nextRound),
    waiverIndex: 0,
  };
}

export function resolveBidRound(
  state: DraftState,
  rng: () => number = Math.random,
): DraftState {
  if (state.phase !== 'bid_select') return state;

  // Auto-submit bids for any pending CPU teams
  const bids: Record<string, string> = { ...state.submittedBids };
  for (const teamId of state.pendingBidTeamIds) {
    if (bids[teamId]) continue;
    const roster = state.rosters[teamId];
    if (roster && !roster.isHuman) {
      const legal = getLegalCandidatesForTeam(state, teamId);
      const pick = chooseCpuPick(roster, legal, rng);
      if (pick) {
        bids[teamId] = pick.id;
      }
    }
  }

  // Group pending teams by their chosen cardId
  const cardById = new Map<string, PlayerCard>();
  for (const c of state.sharedPool) cardById.set(c.id, c);

  const contendersByCard = new Map<string, string[]>();
  const allSubmitted: { teamId: string; card: PlayerCard }[] = [];
  for (const teamId of state.pendingBidTeamIds) {
    const cid = bids[teamId];
    const card = cid ? cardById.get(cid) : undefined;
    if (!card) continue;
    allSubmitted.push({ teamId, card });
    const list = contendersByCard.get(cid) ?? [];
    list.push(teamId);
    contendersByCard.set(cid, list);
  }

  let next = state;
  const uncontested: { teamId: string; card: PlayerCard; slot: RosterSlotKey }[] = [];
  const lotteries: LotteryResult[] = [];
  const losingTeamIds: string[] = [];

  for (const [cid, contenders] of contendersByCard.entries()) {
    const card = cardById.get(cid)!;
    if (contenders.length === 1) {
      const teamId = contenders[0];
      const slot = findOpenSlotForCard(next.rosters[teamId], card);
      if (slot) {
        next = assignCardToRoster(next, teamId, card, slot, {
          wasBid: true,
          wasWonLottery: false,
          wasHazure: next.isHazureBid,
        });
        uncontested.push({ teamId, card, slot });
      } else {
        losingTeamIds.push(teamId);
      }
    } else {
      const winnerIdx = Math.floor(rng() * contenders.length);
      const winnerTeamId = contenders[winnerIdx];
      const slot = findOpenSlotForCard(next.rosters[winnerTeamId], card);
      if (slot) {
        next = assignCardToRoster(next, winnerTeamId, card, slot, {
          wasBid: true,
          wasWonLottery: true,
          wasHazure: next.isHazureBid,
        });
      }
      lotteries.push({
        card,
        contenderTeamIds: [...contenders],
        winnerTeamId,
        round: next.round,
      });
      for (const tid of contenders) {
        if (tid !== winnerTeamId || !slot) {
          losingTeamIds.push(tid);
        }
      }
    }
  }

  // Handle any team whose bid couldn't be resolved
  for (const teamId of state.pendingBidTeamIds) {
    if (!bids[teamId] && !losingTeamIds.includes(teamId)) {
      losingTeamIds.push(teamId);
    }
  }

  return {
    ...next,
    phase: 'bid_reveal',
    pendingBidTeamIds: losingTeamIds,
    submittedBids: {},
    bidTurnIndex: 0,
    lastReveal: {
      round: state.round,
      uncontested,
      lotteries,
      allSubmitted,
    },
  };
}

export function submitSecretBid(
  state: DraftState,
  teamId: string,
  cardId: string,
  rng: () => number = Math.random,
): DraftState {
  if (state.phase !== 'bid_select') return state;
  if (!state.pendingBidTeamIds.includes(teamId)) return state;
  const card = getPoolForTeam(state, teamId).find((c) => c.id === cardId);
  if (!card || !canDraftCard(state, teamId, card)) return state;

  const updated: DraftState = {
    ...state,
    submittedBids: { ...state.submittedBids, [teamId]: cardId },
    bidTurnIndex: state.bidTurnIndex + 1,
  };

  // If all human teams in pendingBidTeamIds have submitted, resolve immediately!
  const remainingHumans = updated.pendingBidTeamIds.filter(
    (id) => updated.rosters[id]?.isHuman && !updated.submittedBids[id],
  );
  if (remainingHumans.length === 0) {
    return resolveBidRound(updated, rng);
  }
  return updated;
}

export function continueAfterBidReveal(
  state: DraftState,
  rng: () => number = Math.random,
): DraftState {
  if (state.phase !== 'bid_reveal') return state;
  if (state.pendingBidTeamIds.length === 0) {
    return advanceToNextRound(state);
  }

  const nextState: DraftState = {
    ...state,
    phase: 'bid_select',
    isHazureBid: true,
    submittedBids: {},
    bidTurnIndex: 0,
    lastReveal: null,
  };

  // If only CPU teams lost, resolve their re-bids immediately
  const pendingHumans = nextState.pendingBidTeamIds.filter(
    (id) => nextState.rosters[id]?.isHuman,
  );
  if (pendingHumans.length === 0) {
    return resolveBidRound(nextState, rng);
  }
  return nextState;
}

export function submitWaiverPick(
  state: DraftState,
  cardId: string,
): DraftState {
  if (state.phase !== 'waiver_pick') return state;
  const teamId = getActiveTeamId(state);
  if (!teamId) return state;

  const card = getPoolForTeam(state, teamId).find((c) => c.id === cardId);
  if (!card || !canDraftCard(state, teamId, card)) return state;

  const slot = findOpenSlotForCard(state.rosters[teamId], card);
  if (!slot) return state;

  const assigned = assignCardToRoster(state, teamId, card, slot, {
    wasBid: false,
    wasWonLottery: false,
    wasHazure: false,
  });

  if (assigned.waiverIndex + 1 >= assigned.waiverOrder.length) {
    return advanceToNextRound(assigned);
  }
  return {
    ...assigned,
    waiverIndex: assigned.waiverIndex + 1,
  };
}

export function runCpuWaiverStep(
  state: DraftState,
  rng: () => number = Math.random,
): DraftState {
  if (state.phase !== 'waiver_pick') return state;
  const teamId = getActiveTeamId(state);
  if (!teamId) return state;
  const roster = state.rosters[teamId];
  if (!roster || roster.isHuman) return state;

  const legal = getLegalCandidatesForTeam(state, teamId);
  const pick = chooseCpuPick(roster, legal, rng);
  if (!pick) {
    // No legal player left in pool — skip cleanly to avoid soft-lock
    if (state.waiverIndex + 1 >= state.waiverOrder.length) {
      return advanceToNextRound(state);
    }
    return { ...state, waiverIndex: state.waiverIndex + 1 };
  }
  return submitWaiverPick(state, pick.id);
}

/** Convenience helper to auto-complete entire remaining draft (great for quick tests or "おまかせ") */
export function autoCompleteDraft(
  state: DraftState,
  rng: () => number = Math.random,
): DraftState {
  let curr = state;
  let guard = 0;
  while (curr.phase !== 'complete' && guard < 1000) {
    guard++;
    if (curr.phase === 'bid_select') {
      const teamId = getActiveTeamId(curr);
      if (teamId) {
        const legal = getLegalCandidatesForTeam(curr, teamId);
        const pick = chooseCpuPick(curr.rosters[teamId], legal, rng);
        if (!pick) break;
        curr = submitSecretBid(curr, teamId, pick.id, rng);
      } else {
        curr = resolveBidRound(curr, rng);
      }
    } else if (curr.phase === 'bid_reveal') {
      curr = continueAfterBidReveal(curr, rng);
    } else if (curr.phase === 'waiver_pick') {
      const teamId = getActiveTeamId(curr);
      if (!teamId) break;
      const legal = getLegalCandidatesForTeam(curr, teamId);
      const pick = chooseCpuPick(curr.rosters[teamId], legal, rng);
      if (!pick) {
        if (curr.waiverIndex + 1 >= curr.waiverOrder.length) {
          curr = advanceToNextRound(curr);
        } else {
          curr = { ...curr, waiverIndex: curr.waiverIndex + 1 };
        }
        continue;
      }
      curr = submitWaiverPick(curr, pick.id);
    }
  }
  return curr;
}
