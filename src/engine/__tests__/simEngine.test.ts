import { describe, expect, it } from 'vitest';
import { buildSyntheticDataset } from './poolGenerator.test';
import { autoCompleteDraft, createDraftState } from '../draftEngine';
import {
  advanceSeasonDays,
  createSeasonState,
  evaluateTeamDefense,
  getBestNine,
  getGoldenGloves,
  getLeaderboards,
  getStandings,
  pickSeasonMvp,
} from '../simEngine';
import { createSeededRng } from '../poolGenerator';
import type { GameConfig, TeamRoster } from '../../types/game';
import type { BatterCard, RosterSlotKey } from '../../types/player';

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

    const goldenGloves = getGoldenGloves(done);
    expect(goldenGloves.length).toBe(8);
  });

  it('rewards elite defense with fewer runs allowed, fewer errors, and more fine plays', () => {
    const ds = buildSyntheticDataset();
    const rng = createSeededRng(777);
    const config: GameConfig = {
      humanCount: 2,
      leagueSize: 2,
      enableCompetitiveBids: false,
      competitiveRounds: 0,
      rerollLimit: 1,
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
        { id: 'elite', name: 'EliteDef', isHuman: true, accentColor: '#10b981', personality: 'balanced', assignedFranchiseId: 'giants', assignedExactTeams: [] },
        { id: 'poor', name: 'PoorDef', isHuman: true, accentColor: '#f43f5e', personality: 'balanced', assignedFranchiseId: 'tigers', assignedExactTeams: [] },
      ],
    };

    const drafted = autoCompleteDraft(createDraftState(ds.allCards, config, 19), rng);
    const fieldSlots: RosterSlotKey[] = ['C', '1B', '2B', '3B', 'SS', 'OF1', 'OF2', 'OF3'];
    const cloneWithDefense = (roster: TeamRoster, defScore: number, fieldScore: number): TeamRoster => {
      const nextSlots = { ...roster.slots };
      for (const s of fieldSlots) {
        const c = nextSlots[s];
        if (c && c.kind === 'batter') {
          nextSlots[s] = {
            ...c,
            simProfile: {
              ...c.simProfile,
              defenseScore: defScore,
              fieldingScore: fieldScore,
            },
          } as BatterCard;
        }
      }
      return { ...roster, slots: nextSlots };
    };

    const eliteRoster = cloneWithDefense(drafted.rosters.elite, 95, 95);
    const poorRoster = cloneWithDefense(drafted.rosters.poor, 20, 20);

    const eliteDef = evaluateTeamDefense(eliteRoster);
    const poorDef = evaluateTeamDefense(poorRoster);
    expect(eliteDef.babipMod).toBeLessThan(poorDef.babipMod);
    expect(eliteDef.dpRate).toBeGreaterThan(poorDef.dpRate);
    expect(eliteDef.errorRate).toBeLessThan(poorDef.errorRate);

    const season = createSeasonState([eliteRoster, poorRoster]);
    const done = advanceSeasonDays(season, season.totalDays, rng);
    const standings = getStandings(done);
    const eliteRow = standings.find((r) => r.teamId === 'elite')!;
    const poorRow = standings.find((r) => r.teamId === 'poor')!;

    expect(eliteRow.ra).toBeLessThan(poorRow.ra);
    expect(eliteRow.errors).toBeLessThan(poorRow.errors);
    expect(eliteRow.savedHits).toBeGreaterThan(poorRow.savedHits);
  });

  it('attributes far more individual errors to low-fielding starters', () => {
    const ds = buildSyntheticDataset();
    const rng = createSeededRng(31415);
    const config: GameConfig = {
      humanCount: 2,
      leagueSize: 2,
      enableCompetitiveBids: false,
      competitiveRounds: 0,
      rerollLimit: 1,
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
        { id: 't1', name: 'A', isHuman: true, accentColor: '#10b981', personality: 'balanced', assignedFranchiseId: 'giants', assignedExactTeams: [] },
        { id: 't2', name: 'B', isHuman: true, accentColor: '#38bdf8', personality: 'balanced', assignedFranchiseId: 'tigers', assignedExactTeams: [] },
      ],
    };
    const drafted = autoCompleteDraft(createDraftState(ds.allCards, config, 5), rng);
    const t1 = { ...drafted.rosters.t1, slots: { ...drafted.rosters.t1.slots } };
    const ss = t1.slots.SS as BatterCard;
    const secondB = t1.slots['2B'] as BatterCard;
    t1.slots.SS = { ...ss, simProfile: { ...ss.simProfile, fieldingScore: 15 } };
    t1.slots['2B'] = { ...secondB, simProfile: { ...secondB.simProfile, fieldingScore: 95 } };

    const season = createSeasonState([t1, drafted.rosters.t2]);
    const done = advanceSeasonDays(season, season.totalDays, rng);

    expect(done.batterStats[ss.id].e).toBeGreaterThan(done.batterStats[secondB.id].e * 3);
  });
});
