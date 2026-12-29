import { describe, expect, it } from 'vitest';
import { buildSyntheticDataset } from './poolGenerator.test';
import { autoCompleteDraft, createDraftState } from '../draftEngine';
import { advanceSeasonDays, createSeasonState, getStandings } from '../simEngine';
import {
  FOREIGN_DRAFT_CHECKPOINTS,
  autoCompleteForeignDraft,
  evaluateCpuTrade,
  executeTrade,
  generateForeignMarket,
  isForeignPlayer,
  shouldTriggerForeignDraft,
  signForeignPlayer,
  startForeignDraftEvent,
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
    makeForeignBatter(3, 'A.カブレラ', 2002),
    makeForeignBatter(4, 'T.ローズ', 2001),
    makeForeignPitcher(1, 'J.スタンリッジ', 'SP', 2011),
    makeForeignPitcher(2, 'M.マイコラス', 'SP', 2015),
    makeForeignPitcher(3, 'K.ジョンソン', 'SP', 2016),
    makeForeignPitcher(4, 'L.モイネロ', 'SP', 2024),
    makeForeignPitcher(5, 'R.マルティネス', 'CL', 2023),
    makeForeignPitcher(6, 'D.サファテ', 'CL', 2017),
    makeForeignPitcher(7, 'R.オスナ', 'CL', 2023),
    makeForeignPitcher(8, 'S.オスン', 'RP', 2019),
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

  it('pauses at Day 50 and Day 95 for mandatory reverse-standings Foreign Draft events', () => {
    const { allCards, config, rng, season: baseSeason } = setupSeason();
    const season0 = createSeasonState(baseSeason.teams, {
      foreignDraftCheckpoints: [...FOREIGN_DRAFT_CHECKPOINTS],
    });

    // Clicking "143 games all at once" must stop right at Day 50!
    let s = advanceSeasonDays(season0, season0.totalDays, rng);
    expect(s.nextDayIndex).toBe(50);
    expect(s.isComplete).toBe(false);
    expect(shouldTriggerForeignDraft(s)).toBe(50);

    const standings50 = getStandings(s);
    const lastPlaceId = standings50[standings50.length - 1].teamId;
    const firstPlaceId = standings50[0].teamId;

    // Trigger Event #1 -> last place picks 1st, first place picks last!
    s = startForeignDraftEvent(s, allCards, config.filter, rng);
    expect(s.activeForeignDraft).not.toBeNull();
    expect(s.activeForeignDraft!.eventNumber).toBe(1);
    expect(s.activeForeignDraft!.orderTeamIds[0]).toBe(lastPlaceId);
    expect(s.activeForeignDraft!.orderTeamIds[s.teams.length - 1]).toBe(firstPlaceId);

    // Cannot advance while event is unresolved
    expect(advanceSeasonDays(s, 10, rng).nextDayIndex).toBe(50);

    // Complete Event #1
    s = autoCompleteForeignDraft(s);
    expect(s.activeForeignDraft).toBeNull();
    expect(s.completedForeignDrafts).toEqual([50]);
    expect(s.transactions.length).toBe(s.teams.length);

    // Advancing again must stop right at Day 95!
    s = advanceSeasonDays(s, s.totalDays, rng);
    expect(s.nextDayIndex).toBe(95);
    expect(shouldTriggerForeignDraft(s)).toBe(95);

    s = startForeignDraftEvent(s, allCards, config.filter, rng);
    expect(s.activeForeignDraft!.eventNumber).toBe(2);
    s = autoCompleteForeignDraft(s);
    expect(s.completedForeignDrafts).toEqual([50, 95]);

    // Now advancing finishes all 143 games cleanly!
    s = advanceSeasonDays(s, s.totalDays, rng);
    expect(s.isComplete).toBe(true);
    expect(s.nextDayIndex).toBe(143);
    expect(s.transactions.length).toBe(s.teams.length * 2);
  });
});
