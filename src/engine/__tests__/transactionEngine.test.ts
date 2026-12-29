import { describe, expect, it } from 'vitest';
import { buildSyntheticDataset } from './poolGenerator.test';
import { autoCompleteDraft, createDraftState } from '../draftEngine';
import { advanceSeasonDays, createSeasonState } from '../simEngine';
import {
  evaluateCpuTrade,
  executeTrade,
  generateForeignMarket,
  isForeignPlayer,
  signForeignPlayer,
} from '../transactionEngine';
import { createSeededRng } from '../poolGenerator';
import { normalizeDataset } from '../../data/loader';
import type { GameConfig } from '../../types/game';
import type { BatterCard, PlayerCard } from '../../types/player';

function makeForeignBatter(idx: number, name: string, year: number): PlayerCard {
  const ds = buildSyntheticDataset();
  const template = ds.batters[0].raw;
  const norm = normalizeDataset(
    [
      {
        ...template,
        year,
        name,
        primary_pos: '一',
        ops_plus: 145 + idx,
        player_url: `ind/foreign_b_${idx}.html`,
      },
    ],
    [],
    'local',
  );
  return norm.batters[0];
}

function makeForeignPitcher(
  idx: number,
  name: string,
  role: 'SP' | 'RP' | 'CL',
  year: number,
): PlayerCard {
  const ds = buildSyntheticDataset();
  const template = ds.pitchers[0].raw;
  const norm = normalizeDataset(
    [],
    [
      {
        ...template,
        year,
        name,
        gs: role === 'SP' ? 25 : 0,
        g: role === 'SP' ? 25 : 55,
        sv: role === 'CL' ? 30 : 0,
        ip: role === 'SP' ? 160 : 52,
        fip_minus: 72 + idx,
        player_url: `ind/foreign_p_${idx}.html`,
      },
    ],
    'local',
  );
  return norm.pitchers[0];
}

function setupSeason() {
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

  const drafted = autoCompleteDraft(createDraftState(ds.allCards, config, 9), rng);
  const extraForeign = [
    makeForeignBatter(1, 'R.バース', 1985),
    makeForeignBatter(2, 'T.オマリー', 1992),
    makeForeignPitcher(1, 'J.スタンリッジ', 'SP', 2011),
    makeForeignPitcher(2, 'M.マイコラス', 'SP', 2015),
    makeForeignPitcher(3, 'R.マルティネス', 'CL', 2023),
    makeForeignPitcher(4, 'D.サファテ', 'CL', 2017),
  ];
  const allCards = [...ds.allCards, ...extraForeign];
  const season = createSeasonState(Object.values(drafted.rosters), {
    initialForeignMarket: generateForeignMarket(
      allCards,
      config.filter,
      {},
      {},
      rng,
    ),
  });
  return { season, allCards, config, rng };
}

describe('transactionEngine', () => {
  it('detects foreign NPB names accurately', () => {
    expect(isForeignPlayer(makeForeignBatter(1, 'R.マルティネス', 2023))).toBe(true);
    expect(isForeignPlayer(makeForeignBatter(2, 'T.オマリー', 1992))).toBe(true);
    expect(isForeignPlayer(makeForeignBatter(3, 'バース', 1985))).toBe(true);
    const ds = buildSyntheticDataset();
    expect(isForeignPlayer(ds.batters[0])).toBe(false);
  });

  it('executes trades, keeps stats intact, enforces deadline, and finishes season cleanly', () => {
    const { season: s0, rng } = setupSeason();
    const sMid = advanceSeasonDays(s0, 30, rng);

    const cardA = sMid.teams[0].slots.SP1!;
    const cardB = sMid.teams[1].slots.SP1!;
    const prevOutsA = sMid.pitcherStats[cardA.id].outs;

    const traded = executeTrade(sMid, sMid.teams[0].teamId, 'SP1', sMid.teams[1].teamId, 'SP1');
    expect('error' in traded).toBe(false);
    if ('error' in traded) return;

    expect(traded.teams[0].slots.SP1?.id).toBe(cardB.id);
    expect(traded.teams[1].slots.SP1?.id).toBe(cardA.id);
    expect(traded.pitcherStats[cardA.id].teamId).toBe(sMid.teams[1].teamId);
    expect(traded.pitcherStats[cardA.id].outs).toBe(prevOutsA);
    expect(traded.tradesUsed[sMid.teams[0].teamId]).toBe(1);
    expect(traded.transactions.length).toBe(1);

    // Finish remaining games safely
    const done = advanceSeasonDays(traded, traded.totalDays, rng);
    expect(done.isComplete).toBe(true);

    // Deadline enforcement
    const late = executeTrade(done, done.teams[0].teamId, 'SP1', done.teams[1].teamId, 'SP1');
    expect('error' in late).toBe(true);
  });

  it('evaluates CPU trade fairness realistically', () => {
    const { season: s0 } = setupSeason();
    const t1 = s0.teams[0];
    const cpu = s0.teams[2];
    const strong = { ...(t1.slots.OF1 as BatterCard), overallScore: 185 };
    const weak = { ...(cpu.slots.OF1 as BatterCard), overallScore: 95 };
    const modSeason = {
      ...s0,
      teams: s0.teams.map((t) =>
        t.teamId === t1.teamId
          ? { ...t, slots: { ...t.slots, OF1: strong } }
          : t.teamId === cpu.teamId
            ? { ...t, slots: { ...t.slots, OF1: weak } }
            : t,
      ),
    };
    const goodOffer = evaluateCpuTrade(modSeason, t1.teamId, 'OF1', cpu.teamId, 'OF1');
    expect(goodOffer.accepted).toBe(true);

    const badOffer = evaluateCpuTrade(modSeason, cpu.teamId, 'OF1', t1.teamId, 'OF1');
    expect(badOffer.accepted).toBe(false);
  });

  it('signs mid-season foreign players, replaces slot, and simulates remainder cleanly', () => {
    const { season: s0, allCards, config, rng } = setupSeason();
    expect(s0.foreignMarket.length).toBe(6);

    const foreignBatter = s0.foreignMarket.find((c) => c.kind === 'batter')!;
    expect(foreignBatter).toBeDefined();

    const sMid = advanceSeasonDays(s0, 40, rng);
    const signed = signForeignPlayer(
      sMid,
      sMid.teams[0].teamId,
      foreignBatter,
      'DH',
      allCards,
      config.filter,
      rng,
    );
    expect('error' in signed).toBe(false);
    if ('error' in signed) return;

    expect(signed.teams[0].slots.DH?.id).toBe(foreignBatter.id);
    expect(signed.batterStats[foreignBatter.id]).toBeDefined();
    expect(signed.foreignSignsUsed[sMid.teams[0].teamId]).toBe(1);
    expect(signed.transactions[0].type).toBe('foreign_sign');

    const done = advanceSeasonDays(signed, signed.totalDays, rng);
    expect(done.isComplete).toBe(true);
    expect(done.batterStats[foreignBatter.id].pa).toBeGreaterThan(200);
  });
});
