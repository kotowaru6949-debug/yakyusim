import type { League, RankLetter } from './raw';
import type { PlayerCard, RosterSlotKey } from './player';

export type RestrictionMode = 'shared' | 'per_team';

export interface PoolFilterConfig {
  mode: RestrictionMode;
  yearStart: number;
  yearEnd: number;
  leagues: League[]; // empty means both
  useLineages: boolean;
  mergeKintetsu: boolean;
  selectedFranchises: string[]; // lineage IDs (when useLineages=true)
  selectedTeams: string[]; // exact 36-team names (when useLineages=false)
  qualifiedOnly: boolean;
  relaxedThresholds: boolean;
  noDuplicatePlayer: boolean;
  perTeamPoolSize: number; // candidates per team in per_team mode
  sharedPoolMultiplier: number; // candidates per team in shared mode (25..30)
}

export type CpuPersonality = 'offense' | 'pitching' | 'balanced';

export interface TeamSetup {
  id: string;
  name: string;
  isHuman: boolean;
  accentColor: string;
  personality: CpuPersonality;
  assignedFranchiseId: string; // used in per_team mode when useLineages=true
  assignedExactTeams: string[]; // used in per_team mode when useLineages=false
}

export interface GameConfig {
  humanCount: number;
  leagueSize: 2 | 3 | 4 | 6;
  enableCompetitiveBids: boolean;
  competitiveRounds: number; // default 5
  rerollLimit: number;
  filter: PoolFilterConfig;
  teams: TeamSetup[];
}

export interface TeamRoster {
  teamId: string;
  teamName: string;
  isHuman: boolean;
  accentColor: string;
  personality: CpuPersonality;
  slots: Partial<Record<RosterSlotKey, PlayerCard>>;
  battingOrder: RosterSlotKey[]; // length 9 when complete
  rotationOrder: RosterSlotKey[]; // ['SP1'..'SP6']
  bullpenOrder: RosterSlotKey[]; // ['RP1'..'RP4']
  closerSlot: RosterSlotKey; // 'CL'
}

export interface DraftPickLog {
  round: number;
  pickNumber: number;
  teamId: string;
  teamName: string;
  card: PlayerCard;
  slot: RosterSlotKey;
  wasBid: boolean;
  wasWonLottery: boolean;
  wasHazure: boolean;
}

export interface LotteryResult {
  card: PlayerCard;
  contenderTeamIds: string[];
  winnerTeamId: string;
  round: number;
}

export type DraftPhase =
  | 'bid_select' // collecting secret bids from teams one by one
  | 'bid_reveal' // showing simultaneous bids & lottery results
  | 'waiver_pick' // snake waiver pick
  | 'complete';

export interface DraftState {
  config: GameConfig;
  phase: DraftPhase;
  round: number; // 1..20
  totalRounds: number; // 20
  /** For shared mode, all teams share this pool */
  sharedPool: PlayerCard[];
  /** For per_team mode, each team picks from its own pool */
  perTeamPools: Record<string, PlayerCard[]>;
  takenCardIds: Record<string, string>; // cardId -> teamId
  usedPlayerKeys: Record<string, string[]>; // playerKey -> teamIds
  rosters: Record<string, TeamRoster>;
  pickLog: DraftPickLog[];
  rerollsUsed: number;
  /** Secret bid round tracking */
  pendingBidTeamIds: string[]; // teams that still need to win a player this round
  submittedBids: Record<string, string>; // teamId -> cardId
  bidTurnIndex: number; // index into pendingBidTeamIds (human teams only during hotseat)
  isHazureBid: boolean;
  lastReveal: {
    round: number;
    uncontested: { teamId: string; card: PlayerCard; slot: RosterSlotKey }[];
    lotteries: LotteryResult[];
    allSubmitted: { teamId: string; card: PlayerCard }[];
  } | null;
  /** Snake waiver tracking */
  waiverOrder: string[];
  waiverIndex: number;
}

// ---------- Simulation Types ----------

export interface BatterSeasonStats {
  cardId: string;
  teamId: string;
  teamName: string;
  playerName: string;
  year: number;
  origTeam: string;
  primaryPos: string;
  g: number;
  pa: number;
  ab: number;
  h: number;
  doubles: number;
  triples: number;
  hr: number;
  bb: number;
  so: number;
  r: number;
  rbi: number;
  sb: number;
  cs: number;
  e: number;
  savedHits: number;
  avg: number;
  obp: number;
  slg: number;
  ops: number;
}

export interface PitcherSeasonStats {
  cardId: string;
  teamId: string;
  teamName: string;
  playerName: string;
  year: number;
  origTeam: string;
  role: string;
  g: number;
  gs: number;
  w: number;
  l: number;
  sv: number;
  hld: number;
  outs: number;
  ip: number;
  h: number;
  hr: number;
  bb: number;
  so: number;
  r: number;
  er: number;
  era: number;
  whip: number;
  k9: number;
}

export interface TeamStanding {
  teamId: string;
  teamName: string;
  isHuman: boolean;
  accentColor: string;
  g: number;
  w: number;
  l: number;
  t: number;
  winPct: number;
  gb: number;
  rs: number;
  ra: number;
  runDiff: number;
  hr: number;
  sb: number;
  avg: number;
  era: number;
  defenseScore: number;
  defenseRank: RankLetter;
  errors: number;
  savedHits: number;
  last10: ('W' | 'L' | 'T')[];
}

export interface GameResult {
  gameNumber: number; // global index 1..totalGames
  day: number; // 1..143
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: number;
  awayScore: number;
  innings: number;
  homeLine: number[];
  awayLine: number[];
  winPitcherName: string | null;
  lossPitcherName: string | null;
  savePitcherName: string | null;
  highlights: string[];
}

export interface ScheduledMatchup {
  day: number;
  homeTeamId: string;
  awayTeamId: string;
}

export interface TransactionLog {
  id: string;
  day: number;
  type: 'trade' | 'foreign_sign';
  summary: string;
}

export interface ForeignDraftPick {
  teamId: string;
  teamName: string;
  card: PlayerCard;
  replaceSlot: RosterSlotKey;
  replacedPlayerName: string;
}

export interface ForeignDraftEvent {
  eventNumber: 1 | 2;
  triggerDay: number; // 50 or 95
  title: string;
  orderTeamIds: string[]; // reverse standings order (last place -> first place)
  currentIndex: number;
  pool: PlayerCard[];
  picks: ForeignDraftPick[];
}

export interface SeasonState {
  teams: TeamRoster[];
  schedule: ScheduledMatchup[];
  nextDayIndex: number; // 0..143
  totalDays: number; // 143
  games: GameResult[];
  batterStats: Record<string, BatterSeasonStats>;
  pitcherStats: Record<string, PitcherSeasonStats>;
  teamRecords: Record<
    string,
    { w: number; l: number; t: number; rs: number; ra: number; last10: ('W' | 'L' | 'T')[] }
  >;
  rotationIndex: Record<string, number>;
  rpConsecutive: Record<string, number>; // cardId -> consecutive games pitched
  recentHighlights: { day: number; text: string }[];
  isComplete: boolean;
  // Mid-season transactions (trade deadline ~ Day 100 / July 31)
  tradeDeadlineDay: number;
  tradesUsed: Record<string, number>;
  foreignSignsUsed: Record<string, number>;
  foreignScoutRerolls: number;
  foreignMarket: PlayerCard[];
  usedCardIds: Record<string, boolean>;
  usedPlayerKeys: Record<string, boolean>;
  transactions: TransactionLog[];
  // Mandatory mid-season Foreign Player Draft events (Day 50 & Day 95)
  foreignDraftCheckpoints: number[];
  completedForeignDrafts: number[];
  activeForeignDraft: ForeignDraftEvent | null;
}

export interface TitleEntry {
  rank: number;
  playerName: string;
  year: number;
  origTeam: string;
  teamId: string;
  teamName: string;
  cardId: string;
  value: number;
  displayValue: string;
  subText: string;
}

export interface SeasonRecord {
  id: string;
  savedAt: string;
  title: string;
  championTeamName: string;
  championIsHuman: boolean;
  championRecord: string;
  mvpText: string;
  filterSummary: string;
  standings: {
    teamName: string;
    isHuman: boolean;
    w: number;
    l: number;
    t: number;
    winPct: number;
  }[];
}
