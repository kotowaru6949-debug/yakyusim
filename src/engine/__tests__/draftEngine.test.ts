import { describe, expect, it } from 'vitest';
import { buildSyntheticDataset } from './poolGenerator.test';
import {
  autoCompleteDraft,
  canDraftCard,
  continueAfterBidReveal,
  createDraftState,
  submitSecretBid,
} from '../draftEngine';
import { getRosterSlotCounts } from '../cpuAi';
import { createSeededRng } from '../poolGenerator';
import type { GameConfig } from '../../types/game';

function makeConfig(enableBids = true): GameConfig {
  return {
    humanCount: 2,
    leagueSize: 4,
    enableCompetitiveBids: enableBids,
    competitiveRounds: 5,
    rerollLimit: 3,
    filter: {
      mode: 'shared',
      yearStart: 1950,
      yearEnd: 2026,
      leagues: ['セ', 'パ'],
      useLineages: true,
      mergeKintetsu: false,
      selectedFranchises: [],
      selectedTeams: [],
      qualifiedOnly: false,
      relaxedThresholds: false,
      noDuplicatePlayer: true,
      perTeamPoolSize: 38,
      sharedPoolMultiplier: 28,
    },
    teams: [
      { id: 't1', name: 'P1', isHuman: true, accentColor: '#10b981', personality: 'balanced', assignedFranchiseId: 'giants', assignedExactTeams: [] },
      { id: 't2', name: 'P2', isHuman: true, accentColor: '#38bdf8', personality: 'balanced', assignedFranchiseId: 'tigers', assignedExactTeams: [] },
      { id: 't3', name: 'CPU1', isHuman: false, accentColor: '#f59e0b', personality: 'offense', assignedFranchiseId: 'hawks', assignedExactTeams: [] },
      { id: 't4', name: 'CPU2', isHuman: false, accentColor: '#f43f5e', personality: 'pitching', assignedFranchiseId: 'lions', assignedExactTeams: [] },
    ],
  };
}

describe('draftEngine', () => {
  it('handles contested competitive bids and hazure re-bid cleanly', () => {
    const ds = buildSyntheticDataset();
    const rng = createSeededRng(123);
    let state = createDraftState(ds.allCards, makeConfig(true), 7);
    expect(state.phase).toBe('bid_select');

    const topCard = state.sharedPool[0];
    // Both P1 and P2 bid on the exact same card -> guaranteed lottery!
    state = submitSecretBid(state, 't1', topCard.id, rng);
    expect(state.phase).toBe('bid_select');
    state = submitSecretBid(state, 't2', topCard.id, rng);

    expect(state.phase).toBe('bid_reveal');
    expect(state.lastReveal).not.toBeNull();
    const lottery = state.lastReveal!.lotteries.find((l) => l.card.id === topCard.id);
    expect(lottery).toBeDefined();
    expect(lottery!.contenderTeamIds).toContain('t1');
    expect(lottery!.contenderTeamIds).toContain('t2');
    expect(state.pendingBidTeamIds.length).toBeGreaterThanOrEqual(1);

    // Losing player cannot draft the already won card
    const loser = lottery!.contenderTeamIds.find((id) => id !== lottery!.winnerTeamId)!;
    expect(canDraftCard(state, loser, topCard)).toBe(false);

    // Move into hazure bid phase
    state = continueAfterBidReveal(state, rng);
    expect(state.phase).toBe('bid_select');
    expect(state.isHazureBid).toBe(true);
  });

  it('completes a full 20-round draft with valid 20-man rosters for all 4 teams', () => {
    const ds = buildSyntheticDataset();
    const rng = createSeededRng(99);
    const initial = createDraftState(ds.allCards, makeConfig(true), 42);
    const done = autoCompleteDraft(initial, rng);

    expect(done.phase).toBe('complete');
    for (const t of done.config.teams) {
      const counts = getRosterSlotCounts(done.rosters[t.id]);
      expect(counts.total).toBe(20);
      expect(counts.batters).toBe(9);
      expect(counts.pitchers).toBe(11);
      expect(done.rosters[t.id].battingOrder.length).toBe(9);
      expect(done.rosters[t.id].rotationOrder.length).toBe(6);
      expect(done.rosters[t.id].bullpenOrder.length).toBe(4);
    }

    // Zero duplicate playerKeys globally
    const allDrafted = done.pickLog.map((p) => p.card.playerKey);
    expect(new Set(allDrafted).size).toBe(allDrafted.length);
  });
});
