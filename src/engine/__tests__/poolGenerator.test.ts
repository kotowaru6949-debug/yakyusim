import { describe, expect, it } from 'vitest';
import type { RawBatter, RawPitcher } from '../../types/raw';
import { normalizeDataset } from '../../data/loader';
import { getEraPresets, getSingleYearShortcuts } from '../../data/teams';
import {
  evaluatePoolAvailability,
  filterCardsByRules,
  generateDraftPools,
} from '../poolGenerator';
import type { GameConfig, TeamSetup } from '../../types/game';
import type { FieldPos } from '../../types/player';

function makeRawBatter(
  idx: number,
  team: string,
  league: 'セ' | 'パ',
  year: number,
  pos: FieldPos,
  opsPlus = 110,
): RawBatter {
  return {
    year,
    league,
    team,
    name: `打者${pos}${idx}`,
    is_qual: true,
    g: 135,
    pa: 540,
    ab: 480,
    r: 70,
    h: 135,
    '2b': 25,
    '3b': 3,
    hr: 18,
    tb: 220,
    rbi: 72,
    sb: 10,
    cs: 3,
    sh: 2,
    sf: 4,
    bb: 50,
    hbp: 4,
    so: 95,
    gdp: 10,
    e: 6,
    avg: 0.281,
    obp: 0.35,
    slg: 0.458,
    ops: 0.808,
    age: 27,
    ops_plus: opsPlus,
    obp_plus: 108,
    avg_plus: 106,
    isop: 0.177,
    isop_plus: 112,
    isod: 0.069,
    k_pct: 17.6,
    bb_pct: 9.3,
    bb_k: 0.53,
    sb_pct: 76.9,
    wsb: 1.2,
    meet: 68,
    meet_rank: 'C',
    power: 72,
    power_rank: 'B',
    speed: 65,
    speed_rank: 'C',
    defense: 62,
    defense_rank: 'C',
    fielding: 60,
    fielding_rank: 'C',
    primary_pos: pos,
    rf: 2.0,
    rrf: 102,
    fpct: 0.985,
    player_url: `ind/b_${team}_${pos}_${idx}.html`,
  };
}

function makeRawPitcher(
  idx: number,
  team: string,
  league: 'セ' | 'パ',
  year: number,
  role: 'SP' | 'RP' | 'CL',
  fipMinus = 92,
): RawPitcher {
  const isSp = role === 'SP';
  const isCl = role === 'CL';
  return {
    year,
    league,
    team,
    name: `投手${role}${idx}`,
    is_qual: isSp,
    g: isSp ? 25 : 55,
    gs: isSp ? 25 : 0,
    cg: isSp ? 2 : 0,
    sho: isSp ? 1 : 0,
    w: isSp ? 11 : 3,
    l: isSp ? 7 : 2,
    sv: isCl ? 30 : 0,
    hld: role === 'RP' ? 22 : 0,
    ip: isSp ? 160 : 52,
    tbf: isSp ? 640 : 210,
    h: isSp ? 135 : 40,
    hr: isSp ? 12 : 3,
    bb: isSp ? 42 : 15,
    hbp: 4,
    so: isSp ? 145 : 58,
    er: isSp ? 52 : 15,
    era: isSp ? 2.93 : 2.6,
    age: 26,
    fip: isSp ? 3.0 : 2.7,
    fip_minus: fipMinus,
    era_minus: 90,
    k_pct: isSp ? 22.6 : 27.6,
    bb_pct: isSp ? 6.6 : 7.1,
    hr_pct: 1.9,
    k_bb_pct: isSp ? 16.0 : 20.5,
    k_pct_plus: isSp ? 110 : 128,
    bb_pct_minus: 88,
    hr_pct_minus: 85,
    k_bb: isSp ? 103 : 43,
    k9: isSp ? 8.16 : 10.0,
    bb9: isSp ? 2.36 : 2.6,
    hr9: 0.68,
    control: 70,
    control_rank: 'B',
    stuff: 76,
    stuff_rank: 'B',
    stamina: isSp ? 78 : 42,
    stamina_rank: isSp ? 'B' : 'E',
    player_url: `ind/p_${team}_${role}_${idx}.html`,
  };
}

export function buildSyntheticDataset() {
  const batters: RawBatter[] = [];
  const pitchers: RawPitcher[] = [];
  const teams: [string, 'セ' | 'パ'][] = [
    ['巨人', 'セ'],
    ['阪神', 'セ'],
    ['南海', 'パ'],
    ['ソフトバンク', 'パ'],
  ];
  const positions: FieldPos[] = ['捕', '一', '二', '三', '遊', '外', '外', '外'];

  for (const [team, lg] of teams) {
    const year = team === '南海' ? 1973 : 2023;
    for (let i = 0; i < 4; i++) {
      for (let pIdx = 0; pIdx < positions.length; pIdx++) {
        batters.push(
          makeRawBatter(i * 10 + pIdx, team, lg, year, positions[pIdx], 90 + (i % 4) * 20),
        );
      }
      for (let s = 0; s < 6; s++) {
        pitchers.push(makeRawPitcher(i * 10 + s, team, lg, year, 'SP', 75 + s * 8));
      }
      for (let r = 0; r < 4; r++) {
        pitchers.push(makeRawPitcher(i * 10 + r, team, lg, year, 'RP', 72 + r * 10));
      }
      pitchers.push(makeRawPitcher(i, team, lg, year, 'CL', 65 + i * 8));
    }
  }
  return normalizeDataset(batters, pitchers, 'local');
}

function makeTeams(count: number): TeamSetup[] {
  const franchises = ['giants', 'tigers', 'hawks', 'lions'];
  return Array.from({ length: count }, (_, i) => ({
    id: `t${i + 1}`,
    name: `Team${i + 1}`,
    isHuman: i < 2,
    accentColor: '#10b981',
    personality: 'balanced' as const,
    assignedFranchiseId: franchises[i % franchises.length],
    assignedExactTeams: [],
  }));
}

describe('poolGenerator', () => {
  it('filters strictly by lineage and year range and guarantees position depth', () => {
    const ds = buildSyntheticDataset();
    const config: GameConfig = {
      humanCount: 2,
      leagueSize: 4,
      enableCompetitiveBids: true,
      competitiveRounds: 5,
      rerollLimit: 3,
      filter: {
        mode: 'shared',
        yearStart: 1970,
        yearEnd: 2026,
        leagues: ['パ'],
        useLineages: true,
        mergeKintetsu: false,
        selectedFranchises: ['hawks'], // 南海 + ソフトバンク
        selectedTeams: [],
        qualifiedOnly: false,
        relaxedThresholds: false,
        noDuplicatePlayer: true,
        perTeamPoolSize: 38,
        sharedPoolMultiplier: 26,
      },
      teams: makeTeams(4),
    };

    const avail = evaluatePoolAvailability(ds.allCards, config);
    expect(avail.overallStatus).toBe('ok');
    expect(avail.totalBatters).toBeGreaterThanOrEqual(4 * 9);
    expect(avail.totalPitchers).toBeGreaterThanOrEqual(4 * 11);

    const { sharedPool } = generateDraftPools(ds.allCards, config, 42);
    expect(sharedPool.every((c) => c.team === '南海' || c.team === 'ソフトバンク')).toBe(true);
    expect(sharedPool.filter((c) => c.kind === 'batter' && c.primaryPos === '捕').length).toBeGreaterThanOrEqual(4);
    expect(sharedPool.filter((c) => c.kind === 'pitcher' && c.naturalRole === 'SP').length).toBeGreaterThanOrEqual(24);
  });

  it('reports insufficient status when restricted to too few teams without lineage', () => {
    const ds = buildSyntheticDataset();
    const config: GameConfig = {
      humanCount: 2,
      leagueSize: 4,
      enableCompetitiveBids: true,
      competitiveRounds: 5,
      rerollLimit: 3,
      filter: {
        mode: 'shared',
        yearStart: 2020,
        yearEnd: 2026,
        leagues: ['パ'],
        useLineages: false,
        mergeKintetsu: false,
        selectedFranchises: [],
        selectedTeams: ['南海'], // only exists in 1973 in synthetic dataset
        qualifiedOnly: false,
        relaxedThresholds: false,
        noDuplicatePlayer: true,
        perTeamPoolSize: 38,
        sharedPoolMultiplier: 26,
      },
      teams: makeTeams(4),
    };
    const avail = evaluatePoolAvailability(ds.allCards, config);
    expect(avail.overallStatus).toBe('insufficient');
    expect(avail.suggestions.length).toBeGreaterThan(0);
  });

  it('automatically picks up new future years and team names in dataset and presets', () => {
    const batters = [
      makeRawBatter(1, '新球団テスト', 'パ', 2027, '遊', 120),
    ];
    const pitchers = [
      makeRawPitcher(1, '巨人', 'セ', 1950, 'SP', 88),
    ];
    const ds = normalizeDataset(batters, pitchers, 'network');
    expect(ds.yearRange).toEqual({ min: 1950, max: 2027 });
    expect(ds.availableTeams).toContain('新球団テスト');

    const presets = getEraPresets(ds.yearRange.min, ds.yearRange.max);
    const allPreset = presets.find((p) => p.id === 'all');
    const reiwaPreset = presets.find((p) => p.id === 'reiwa');
    expect(allPreset?.end).toBe(2027);
    expect(reiwaPreset?.end).toBe(2027);

    const shortcuts = getSingleYearShortcuts(2027);
    expect(shortcuts[0]).toBe(2027);
    expect(shortcuts).toContain(2026);
  });

  it('ignores stale league filter when explicit team/franchise like 広島 is selected', () => {
    const batters = [makeRawBatter(1, '広島', 'セ', 2023, '外', 130)];
    const pitchers = [makeRawPitcher(1, '広島', 'セ', 2023, 'SP', 85)];
    const ds = normalizeDataset(batters, pitchers, 'local');

    const byLineage = filterCardsByRules(ds.allCards, {
      mode: 'shared',
      yearStart: 1950,
      yearEnd: 2026,
      leagues: ['パ'], // stale Pa-League filter from previous preset/topic
      useLineages: true,
      mergeKintetsu: false,
      selectedFranchises: ['carp'],
      selectedTeams: [],
      qualifiedOnly: false,
      relaxedThresholds: false,
      noDuplicatePlayer: true,
      perTeamPoolSize: 38,
      sharedPoolMultiplier: 26,
    });
    expect(byLineage.length).toBe(2);

    const byExact = filterCardsByRules(ds.allCards, {
      mode: 'shared',
      yearStart: 1950,
      yearEnd: 2026,
      leagues: ['パ'],
      useLineages: false,
      mergeKintetsu: false,
      selectedFranchises: [],
      selectedTeams: ['広島'],
      qualifiedOnly: false,
      relaxedThresholds: false,
      noDuplicatePlayer: true,
      perTeamPoolSize: 38,
      sharedPoolMultiplier: 26,
    });
    expect(byExact.length).toBe(2);
  });
});
