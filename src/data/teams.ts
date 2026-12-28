import type { League } from '../types/raw';
import type { PoolFilterConfig } from '../types/game';

export const ALL_EXACT_TEAMS = [
  'DeNA',
  'アトムズ',
  'オリックス',
  'クラウン',
  'サンケイ',
  'ソフトバンク',
  'ダイエー',
  'トンボ',
  'ヤクルト',
  'ロッテ',
  '中日',
  '南海',
  '国鉄',
  '大映',
  '大毎',
  '大洋',
  '太平洋',
  '巨人',
  '広島',
  '日拓',
  '日本ハム',
  '東京',
  '東急',
  '東映',
  '松竹',
  '楽天',
  '横浜',
  '毎日',
  '洋松',
  '西日本',
  '西武',
  '西鉄',
  '近鉄',
  '阪急',
  '阪神',
  '高橋',
] as const;

export interface FranchiseLineage {
  id: string;
  name: string;
  shortName: string;
  league: League;
  color: string;
  region: 'tokyo' | 'kanto' | 'kansai' | 'chubu' | 'chugoku' | 'kyushu' | 'tohoku' | 'hokkaido' | 'historic';
  teams: string[];
  isDefunct?: boolean;
}

export const FRANCHISE_LINEAGES: FranchiseLineage[] = [
  {
    id: 'giants',
    name: '巨人',
    shortName: '巨人',
    league: 'セ',
    color: '#f97316',
    region: 'tokyo',
    teams: ['巨人'],
  },
  {
    id: 'tigers',
    name: '阪神',
    shortName: '阪神',
    league: 'セ',
    color: '#eab308',
    region: 'kansai',
    teams: ['阪神'],
  },
  {
    id: 'dragons',
    name: '中日',
    shortName: '中日',
    league: 'セ',
    color: '#3b82f6',
    region: 'chubu',
    teams: ['中日'],
  },
  {
    id: 'carp',
    name: '広島',
    shortName: '広島',
    league: 'セ',
    color: '#ef4444',
    region: 'chugoku',
    teams: ['広島'],
  },
  {
    id: 'swallows',
    name: 'ヤクルト系譜',
    shortName: 'ヤク',
    league: 'セ',
    color: '#22c55e',
    region: 'tokyo',
    teams: ['ヤクルト', 'アトムズ', 'サンケイ', '国鉄'],
  },
  {
    id: 'baystars',
    name: 'DeNA系譜',
    shortName: 'DeNA',
    league: 'セ',
    color: '#0ea5e9',
    region: 'kanto',
    teams: ['DeNA', '横浜', '大洋', '洋松'],
  },
  {
    id: 'hawks',
    name: 'ソフトバンク系譜',
    shortName: 'SB系',
    league: 'パ',
    color: '#facc15',
    region: 'kyushu',
    teams: ['ソフトバンク', 'ダイエー', '南海'],
  },
  {
    id: 'lions',
    name: '西武系譜',
    shortName: '西武系',
    league: 'パ',
    color: '#38bdf8',
    region: 'kanto',
    teams: ['西武', 'クラウン', '太平洋', '西鉄'],
  },
  {
    id: 'marines',
    name: 'ロッテ系譜',
    shortName: 'ロッテ系',
    league: 'パ',
    color: '#94a3b8',
    region: 'kanto',
    teams: ['ロッテ', '東京', '大毎', '毎日'],
  },
  {
    id: 'fighters',
    name: '日本ハム系譜',
    shortName: '日ハム系',
    league: 'パ',
    color: '#06b6d4',
    region: 'hokkaido',
    teams: ['日本ハム', '日拓', '東映', '東急'],
  },
  {
    id: 'buffaloes',
    name: 'オリックス系譜',
    shortName: 'オリ系',
    league: 'パ',
    color: '#6366f1',
    region: 'kansai',
    teams: ['オリックス', '阪急'],
  },
  {
    id: 'eagles',
    name: '楽天',
    shortName: '楽天',
    league: 'パ',
    color: '#991b1b',
    region: 'tohoku',
    teams: ['楽天'],
  },
  {
    id: 'defunct',
    name: '消滅・統合球団',
    shortName: '消滅',
    league: 'パ',
    color: '#a855f7',
    region: 'historic',
    teams: ['近鉄', '大映', '松竹', '高橋', 'トンボ', '西日本'],
    isDefunct: true,
  },
];

export const ACTIVE_FRANCHISE_IDS = FRANCHISE_LINEAGES.filter((f) => !f.isDefunct).map((f) => f.id);

export const FRANCHISE_BY_ID: Record<string, FranchiseLineage> = Object.fromEntries(
  FRANCHISE_LINEAGES.map((f) => [f.id, f]),
);

export function getTeamsForFranchise(franchiseId: string, mergeKintetsu: boolean): string[] {
  const f = FRANCHISE_BY_ID[franchiseId];
  if (!f) return [];
  if (franchiseId === 'buffaloes' && mergeKintetsu) {
    return [...f.teams, '近鉄'];
  }
  if (franchiseId === 'defunct' && mergeKintetsu) {
    return f.teams.filter((t) => t !== '近鉄');
  }
  return [...f.teams];
}

export function resolveAllowedTeams(filter: PoolFilterConfig): Set<string> | null {
  if (filter.useLineages) {
    if (filter.selectedFranchises.length === 0) return null;
    const set = new Set<string>();
    for (const id of filter.selectedFranchises) {
      for (const team of getTeamsForFranchise(id, filter.mergeKintetsu)) {
        set.add(team);
      }
    }
    return set;
  }
  if (filter.selectedTeams.length === 0) return null;
  return new Set(filter.selectedTeams);
}

export interface RegionalPreset {
  id: string;
  label: string;
  leagues: League[];
  franchiseIds: string[];
}

export const REGIONAL_PRESETS: RegionalPreset[] = [
  { id: 'all', label: '全12球団＋消滅', leagues: ['セ', 'パ'], franchiseIds: [] },
  {
    id: 'cl',
    label: 'セ・リーグ',
    leagues: ['セ'],
    franchiseIds: ['giants', 'tigers', 'dragons', 'carp', 'swallows', 'baystars'],
  },
  {
    id: 'pl',
    label: 'パ・リーグ',
    leagues: ['パ'],
    franchiseIds: ['hawks', 'lions', 'marines', 'fighters', 'buffaloes', 'eagles'],
  },
  {
    id: 'kanto',
    label: '在京・関東',
    leagues: ['セ', 'パ'],
    franchiseIds: ['giants', 'swallows', 'baystars', 'lions', 'marines'],
  },
  {
    id: 'kansai',
    label: '関西球団',
    leagues: ['セ', 'パ'],
    franchiseIds: ['tigers', 'buffaloes', 'defunct'],
  },
  {
    id: 'kyushu_west',
    label: '西日本系',
    leagues: ['セ', 'パ'],
    franchiseIds: ['tigers', 'carp', 'hawks', 'buffaloes'],
  },
];

export interface EraPreset {
  id: string;
  label: string;
  start: number;
  end: number;
}

export function getEraPresets(minYear: number, maxYear: number): EraPreset[] {
  const shortYear = (y: number) => String(y).slice(-2);
  const presets: EraPreset[] = [
    { id: 'all', label: 'オールタイム', start: minYear, end: maxYear },
    { id: 'showa', label: `昭和 (${shortYear(minYear)}-88)`, start: minYear, end: Math.min(1988, maxYear) },
    { id: 'heisei', label: '平成 (89-18)', start: 1989, end: Math.min(2018, maxYear) },
    { id: 'reiwa', label: `令和 (19-${shortYear(maxYear)})`, start: 2019, end: maxYear },
    { id: '80s', label: '80年代', start: 1980, end: 1989 },
    { id: '90s', label: '90年代', start: 1990, end: 1999 },
    { id: '00s', label: '00年代', start: 2000, end: 2009 },
    { id: '10s', label: '10年代', start: 2010, end: 2019 },
  ];
  for (let decade = 2020; decade <= maxYear; decade += 10) {
    const end = Math.min(decade + 9, maxYear);
    presets.push({
      id: `${String(decade).slice(-2)}s`,
      label: `${String(decade).slice(-2)}年代`,
      start: decade,
      end,
    });
  }
  return presets.filter((p) => p.start <= maxYear && p.start <= p.end);
}

export function getSingleYearShortcuts(maxYear: number): number[] {
  const base = [maxYear, maxYear - 1, 2023, 2013, 2003, 1998, 1985, 1973];
  return [...new Set(base)].filter((y) => y >= 1950 && y <= maxYear);
}

export const TEAM_ACCENT_COLORS = [
  '#10b981', // emerald
  '#38bdf8', // sky
  '#f59e0b', // amber
  '#f43f5e', // rose
  '#a78bfa', // violet
  '#22d3ee', // cyan
] as const;

export interface RandomTopic {
  title: string;
  description: string;
  patch: Partial<PoolFilterConfig>;
}

function buildRandomTopics(minYear: number, maxYear: number): RandomTopic[] {
  return [
    {
      title: '令和オールスター',
      description: `2019〜${maxYear}年の両リーグ選手でガチンコ勝負`,
      patch: {
        mode: 'shared',
        yearStart: 2019,
        yearEnd: maxYear,
        leagues: ['セ', 'パ'],
        useLineages: true,
        selectedFranchises: [],
      },
    },
    {
      title: '平成パ・リーグ最強決定戦',
      description: '1989〜2018年のパ・リーグ系譜（近鉄込み）限定',
      patch: {
        mode: 'shared',
        yearStart: 1989,
        yearEnd: 2018,
        leagues: ['パ'],
        useLineages: true,
        mergeKintetsu: true,
        selectedFranchises: ['hawks', 'lions', 'marines', 'fighters', 'buffaloes', 'eagles'],
      },
    },
    {
      title: '90年代セ・リーグ熱闘編',
      description: '1990〜1999年のセ・リーグ6球団限定ドラフト',
      patch: {
        mode: 'shared',
        yearStart: 1990,
        yearEnd: 1999,
        leagues: ['セ'],
        useLineages: true,
        selectedFranchises: ['giants', 'tigers', 'dragons', 'carp', 'swallows', 'baystars'],
      },
    },
    {
      title: '昭和レジェンド時代',
      description: `${minYear}〜1988年の伝説のOBたちで編成`,
      patch: {
        mode: 'shared',
        yearStart: minYear,
        yearEnd: 1988,
        leagues: ['セ', 'パ'],
        useLineages: true,
        selectedFranchises: [],
      },
    },
    {
      title: '2000年代ラビット世代',
      description: '2000〜2009年の打高投低時代を生き抜け',
      patch: {
        mode: 'shared',
        yearStart: 2000,
        yearEnd: 2009,
        leagues: ['セ', 'パ'],
        useLineages: true,
        selectedFranchises: [],
      },
    },
    {
      title: `${maxYear}年シャッフルドラフト`,
      description: `${maxYear}年単一年度の最新選手のみで組むペナント`,
      patch: {
        mode: 'shared',
        yearStart: maxYear,
        yearEnd: maxYear,
        leagues: ['セ', 'パ'],
        useLineages: true,
        selectedFranchises: [],
        qualifiedOnly: false,
        relaxedThresholds: true,
      },
    },
    {
      title: '関西・東海ライバル戦',
      description: '阪神・中日・オリックス・近鉄の系譜限定',
      patch: {
        mode: 'shared',
        yearStart: 1980,
        yearEnd: maxYear,
        leagues: ['セ', 'パ'],
        useLineages: true,
        mergeKintetsu: true,
        selectedFranchises: ['tigers', 'dragons', 'buffaloes'],
      },
    },
    {
      title: 'オールタイム球団対抗戦',
      description: '各自が担当球団の歴代選手だけで戦う夢の対決',
      patch: {
        mode: 'per_team',
        yearStart: minYear,
        yearEnd: maxYear,
        leagues: ['セ', 'パ'],
        useLineages: true,
        mergeKintetsu: true,
        selectedFranchises: [],
      },
    },
    {
      title: '1980年代黄金期ドラフト',
      description: '1980〜1989年の西武・巨人・阪急らのスター競演',
      patch: {
        mode: 'shared',
        yearStart: 1980,
        yearEnd: 1989,
        leagues: ['セ', 'パ'],
        useLineages: true,
        selectedFranchises: [],
      },
    },
    {
      title: '2010年代投手王国時代',
      description: '2010〜2019年の統一球〜近代野球世代限定',
      patch: {
        mode: 'shared',
        yearStart: 2010,
        yearEnd: 2019,
        leagues: ['セ', 'パ'],
        useLineages: true,
        selectedFranchises: [],
      },
    },
  ];
}

export function generateRandomTopic(
  minYear = 1950,
  maxYear = 2026,
  excludeTitle?: string,
): RandomTopic {
  const topics = buildRandomTopics(minYear, maxYear);
  const candidates = excludeTitle
    ? topics.filter((t) => t.title !== excludeTitle)
    : topics;
  const idx = Math.floor(Math.random() * candidates.length);
  return candidates[idx] ?? topics[0];
}

export function formatFilterSummary(filter: PoolFilterConfig): string {
  const era =
    filter.yearStart === filter.yearEnd
      ? `${filter.yearStart}年`
      : `${filter.yearStart}〜${filter.yearEnd}年`;
  const league =
    filter.leagues.length === 1 ? `${filter.leagues[0]}リーグ` : '両リーグ';
  if (filter.mode === 'per_team') {
    return `${era} / 球団対抗モード`;
  }
  if (filter.useLineages) {
    if (filter.selectedFranchises.length === 0) {
      return `${era} / ${league}`;
    }
    const names = filter.selectedFranchises
      .map((id) => FRANCHISE_BY_ID[id]?.shortName ?? id)
      .slice(0, 4)
      .join('・');
    const suffix =
      filter.selectedFranchises.length > 4
        ? `他${filter.selectedFranchises.length - 4}`
        : '';
    return `${era} / ${names}${suffix}`;
  }
  if (filter.selectedTeams.length === 0) {
    return `${era} / ${league}`;
  }
  const names = filter.selectedTeams.slice(0, 4).join('・');
  const suffix =
    filter.selectedTeams.length > 4 ? `他${filter.selectedTeams.length - 4}` : '';
  return `${era} / ${names}${suffix}`;
}
