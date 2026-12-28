import type { League, RankLetter, RawBatter, RawPitcher } from './raw';

export type FieldPos = '捕' | '一' | '二' | '三' | '遊' | '外';
export type BatterPos = FieldPos | '指';
export type PitcherRole = 'SP' | 'RP' | 'CL';

export type RosterSlotKey =
  | 'C'
  | '1B'
  | '2B'
  | '3B'
  | 'SS'
  | 'OF1'
  | 'OF2'
  | 'OF3'
  | 'DH'
  | 'SP1'
  | 'SP2'
  | 'SP3'
  | 'SP4'
  | 'SP5'
  | 'SP6'
  | 'RP1'
  | 'RP2'
  | 'RP3'
  | 'RP4'
  | 'CL';

export const BATTER_SLOTS: readonly RosterSlotKey[] = [
  'C',
  '1B',
  '2B',
  '3B',
  'SS',
  'OF1',
  'OF2',
  'OF3',
  'DH',
] as const;

export const SP_SLOTS: readonly RosterSlotKey[] = [
  'SP1',
  'SP2',
  'SP3',
  'SP4',
  'SP5',
  'SP6',
] as const;

export const RP_SLOTS: readonly RosterSlotKey[] = [
  'RP1',
  'RP2',
  'RP3',
  'RP4',
] as const;

export const ALL_SLOTS: readonly RosterSlotKey[] = [
  ...BATTER_SLOTS,
  ...SP_SLOTS,
  ...RP_SLOTS,
  'CL',
] as const;

export const SLOT_LABEL: Record<RosterSlotKey, string> = {
  C: '捕',
  '1B': '一',
  '2B': '二',
  '3B': '三',
  SS: '遊',
  OF1: '外1',
  OF2: '外2',
  OF3: '外3',
  DH: 'DH',
  SP1: '先1',
  SP2: '先2',
  SP3: '先3',
  SP4: '先4',
  SP5: '先5',
  SP6: '先6',
  RP1: '中1',
  RP2: '中2',
  RP3: '中3',
  RP4: '中4',
  CL: '抑',
};

export type Tier = 'S' | 'A' | 'B' | 'C';

export interface BatterSimProfile {
  adjOpsPlus: number;
  adjObpPlus: number;
  adjAvgPlus: number;
  adjIsopPlus: number;
  kRate: number;
  bbRate: number;
  hrRate: number;
  doubleShare: number; // share of non-HR hits that are 2B
  tripleShare: number; // share of non-HR hits that are 3B
  babipRate: number;
  sbAttemptRate: number; // per time on first base
  sbSuccessRate: number;
  defenseScore: number; // 1..99
  fieldingScore: number; // 1..99
  speedScore: number; // 1..99
  regressionWeight: number;
}

export interface PitcherSimProfile {
  adjFipMinus: number;
  adjKbbPctPlus: number;
  adjKPctPlus: number;
  adjBbPctMinus: number;
  adjHrPctMinus: number;
  kRate: number;
  bbRate: number;
  hrRate: number;
  babipRate: number;
  targetOuts: number; // expected outs per appearance (for SP starts)
  clutchBonus: number; // small bonus for natural CL in 9th
  regressionWeight: number;
}

export interface BatterCard {
  kind: 'batter';
  id: string;
  playerKey: string;
  year: number;
  league: League;
  team: string;
  name: string;
  normalizedName: string;
  age: number;
  isQual: boolean;
  primaryPos: BatterPos;
  wasTwoWayPitcher: boolean;
  overallScore: number;
  tier: Tier;
  raw: RawBatter;
  simProfile: BatterSimProfile;
}

export interface PitcherCard {
  kind: 'pitcher';
  id: string;
  playerKey: string;
  year: number;
  league: League;
  team: string;
  name: string;
  normalizedName: string;
  age: number;
  isQual: boolean;
  naturalRole: PitcherRole;
  derivedKbbPctPlus: number;
  overallScore: number;
  tier: Tier;
  raw: RawPitcher;
  simProfile: PitcherSimProfile;
}

export type PlayerCard = BatterCard | PitcherCard;
export type RankDisplay = { value: number; rank: RankLetter };
