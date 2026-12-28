import { describe, expect, it } from 'vitest';
import { buildSyntheticDataset } from './poolGenerator.test';
import { autoCompleteDraft, createDraftState } from '../draftEngine';
import {
  advanceSeasonDays,
  createSeasonState,
  getBestNine,
  getLeaderboards,
  getStandings,
  pickSeasonMvp,
} from '../simEngine';
import { createSeededRng } from '../poolGenerator';
import type { GameConfig } from '../../types/game';

describe('simEngine', () => {
  it('simulates a complete 4-team x 143-game season fast with realistic stats', () => {
    const ds = buildSyntheticDataset();
    const rng = createSeededRng(2026);
    const config: GameConfig = {
      humanCount: 2,
      leagueSize: 4,
      enableCompetitiveBids: false,
      competitiveRounds: 0,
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

    const drafted = autoCompleteDraft(createDraftState(ds.allCards, config, 11), rng);
    const season0 = createSeasonState(Object.values(drafted.rosters));

    const startMs = performance.now();
    const done = advanceSeasonDays(season0, season0.totalDays, rng);
    const elapsedMs = performance.now() - startMs;

    expect(done.isComplete).toBe(true);
    expect(elapsedMs).toBeLessThan(1000);

    const standings = getStandings(done);
    expect(standings.length).toBe(4);
    for (const s of standings) {
      expect(s.g).toBe(143);
      expect(s.w + s.l + s.t).toBe(143);
      expect(Number.isFinite(s.avg)).toBe(true);
      expect(Number.isFinite(s.era)).toBe(true);
      expect(s.avg).toBeGreaterThan(0.19);
      expect(s.avg).toBeLessThan(0.35);
      expect(s.era).toBeGreaterThan(1.8);
      expect(s.era).toBeLessThan(6.0);
    }

    // Check zero NaN across all batter and pitcher stats
    for (const b of Object.values(done.batterStats)) {
      expect(Number.isNaN(b.avg)).toBe(false);
      expect(Number.isNaN(b.ops)).toBe(false);
    }
    for (const p of Object.values(done.pitcherStats)) {
      expect(Number.isNaN(p.era)).toBe(false);
      expect(Number.isNaN(p.whip)).toBe(false);
    }

    const leaders = getLeaderboards(done);
    expect(leaders.avg.length).toBe(5);
    expect(leaders.hr.length).toBe(5);
    expect(leaders.era.length).toBe(5);
    expect(leaders.sv.length).toBeGreaterThan(0);

    const mvp = pickSeasonMvp(done);
    expect(mvp).not.toBeNull();

    const bestNine = getBestNine(done);
    expect(bestNine.length).toBe(9);
  });
});
