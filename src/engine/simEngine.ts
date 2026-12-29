import type {
  BatterSeasonStats,
  GameResult,
  PitcherSeasonStats,
  ScheduledMatchup,
  SeasonState,
  TeamRoster,
  TeamStanding,
  TitleEntry,
} from '../types/game';
import type {
  BatterCard,
  PitcherCard,
  PlayerCard,
  RosterSlotKey,
} from '../types/player';
import type { RankLetter } from '../types/raw';
import {
  clamp,
  LG_BABIP,
  LG_BB_RATE,
  LG_HR_RATE,
  LG_K_RATE,
} from '../data/loader';

export const SEASON_GAMES_PER_TEAM = 143;

function log5(batterRate: number, pitcherRate: number, leagueRate: number): number {
  const b = clamp(batterRate, 0.002, 0.9);
  const p = clamp(pitcherRate, 0.002, 0.9);
  const l = clamp(leagueRate, 0.002, 0.9);
  const num = (b * p) / l;
  const den = num + ((1 - b) * (1 - p)) / (1 - l);
  return den > 0 ? clamp(num / den, 0.002, 0.65) : l;
}

/** Circle-method 1-factorization cycling to exact 143 games per team */
export function buildSchedule(teams: TeamRoster[]): ScheduledMatchup[] {
  const n = teams.length;
  if (n < 2) return [];
  const ids = teams.map((t) => t.teamId);
  const isOdd = n % 2 === 1;
  const list = isOdd ? [...ids, '__BYE__'] : [...ids];
  const m = list.length;

  const schedule: ScheduledMatchup[] = [];
  const rotating = list.slice(1);
  let cycleRound = 0;

  // Build rounds until every real team has played 143 games
  const gamesPlayed: Record<string, number> = Object.fromEntries(
    ids.map((id) => [id, 0]),
  );

  for (let day = 1; day <= SEASON_GAMES_PER_TEAM * (isOdd ? 2 : 1) + 5; day++) {
    const allDone = ids.every((id) => gamesPlayed[id] >= SEASON_GAMES_PER_TEAM);
    if (allDone) break;

    const circle = [list[0], ...rotating];
    const half = m / 2;
    for (let i = 0; i < half; i++) {
      const a = circle[i];
      const b = circle[m - 1 - i];
      if (a === '__BYE__' || b === '__BYE__') continue;
      if (
        gamesPlayed[a] >= SEASON_GAMES_PER_TEAM ||
        gamesPlayed[b] >= SEASON_GAMES_PER_TEAM
      ) {
        continue;
      }
      const flip = (cycleRound + i) % 2 === 1;
      schedule.push({
        day,
        homeTeamId: flip ? b : a,
        awayTeamId: flip ? a : b,
      });
      gamesPlayed[a]++;
      gamesPlayed[b]++;
    }

    rotating.unshift(rotating.pop()!);
    cycleRound++;
  }

  // Re-index days cleanly 1..totalDays
  const uniqueDays = [...new Set(schedule.map((s) => s.day))].sort((a, b) => a - b);
  const dayMap = new Map(uniqueDays.map((d, idx) => [d, idx + 1]));
  return schedule.map((s) => ({ ...s, day: dayMap.get(s.day) ?? s.day }));
}

export function createSeasonState(
  teams: TeamRoster[],
  options?: {
    initialForeignMarket?: PlayerCard[];
    tradeDeadlineDay?: number;
    foreignDraftCheckpoints?: number[];
  },
): SeasonState {
  const schedule = buildSchedule(teams);
  const totalDays = schedule.reduce((mx, g) => Math.max(mx, g.day), 0);

  const batterStats: Record<string, BatterSeasonStats> = {};
  const pitcherStats: Record<string, PitcherSeasonStats> = {};
  const teamRecords: SeasonState['teamRecords'] = {};
  const rotationIndex: Record<string, number> = {};
  const rpConsecutive: Record<string, number> = {};
  const tradesUsed: Record<string, number> = {};
  const foreignSignsUsed: Record<string, number> = {};
  const usedCardIds: Record<string, boolean> = {};
  const usedPlayerKeys: Record<string, boolean> = {};

  for (const team of teams) {
    teamRecords[team.teamId] = { w: 0, l: 0, t: 0, rs: 0, ra: 0, last10: [] };
    rotationIndex[team.teamId] = 0;
    tradesUsed[team.teamId] = 0;
    foreignSignsUsed[team.teamId] = 0;
    for (const card of Object.values(team.slots)) {
      if (card) {
        usedCardIds[card.id] = true;
        usedPlayerKeys[card.playerKey] = true;
      }
    }

    for (const slot of team.battingOrder) {
      const c = team.slots[slot];
      if (!c || c.kind !== 'batter') continue;
      batterStats[c.id] = {
        cardId: c.id,
        teamId: team.teamId,
        teamName: team.teamName,
        playerName: c.name,
        year: c.year,
        origTeam: c.team,
        primaryPos: c.primaryPos,
        g: 0,
        pa: 0,
        ab: 0,
        h: 0,
        doubles: 0,
        triples: 0,
        hr: 0,
        bb: 0,
        so: 0,
        r: 0,
        rbi: 0,
        sb: 0,
        cs: 0,
        e: 0,
        savedHits: 0,
        avg: 0,
        obp: 0,
        slg: 0,
        ops: 0,
      };
    }

    const pitcherSlots: { slot: RosterSlotKey; role: string }[] = [
      ...team.rotationOrder.map((s) => ({ slot: s, role: '先発' })),
      ...team.bullpenOrder.map((s) => ({ slot: s, role: '中継ぎ' })),
      { slot: team.closerSlot, role: '抑え' },
    ];
    for (const { slot, role } of pitcherSlots) {
      const c = team.slots[slot];
      if (!c || c.kind !== 'pitcher') continue;
      rpConsecutive[c.id] = 0;
      pitcherStats[c.id] = {
        cardId: c.id,
        teamId: team.teamId,
        teamName: team.teamName,
        playerName: c.name,
        year: c.year,
        origTeam: c.team,
        role,
        g: 0,
        gs: 0,
        w: 0,
        l: 0,
        sv: 0,
        hld: 0,
        outs: 0,
        ip: 0,
        h: 0,
        hr: 0,
        bb: 0,
        so: 0,
        r: 0,
        er: 0,
        era: 0,
        whip: 0,
        k9: 0,
      };
    }
  }

  return {
    teams,
    schedule,
    nextDayIndex: 0,
    totalDays,
    games: [],
    batterStats,
    pitcherStats,
    teamRecords,
    rotationIndex,
    rpConsecutive,
    recentHighlights: [],
    isComplete: false,
    tradeDeadlineDay: options?.tradeDeadlineDay ?? 100,
    tradesUsed,
    foreignSignsUsed,
    foreignScoutRerolls: 0,
    foreignMarket: options?.initialForeignMarket ?? [],
    usedCardIds,
    usedPlayerKeys,
    transactions: [],
    foreignDraftCheckpoints: options?.foreignDraftCheckpoints ?? [],
    completedForeignDrafts: [],
    activeForeignDraft: null,
  };
}

export interface FielderDefenseEntry {
  slot: RosterSlotKey;
  card: BatterCard;
  defWeight: number;
  errWeight: number;
}

export interface TeamDefenseMetrics {
  weightedDef: number;
  weightedField: number;
  overallDefense: number;
  defenseRank: RankLetter;
  babipMod: number;
  errorRate: number;
  dpRate: number;
  catcherSbMod: number;
  catcherLeadMod: number;
  ofArmMod: number;
  catcher: BatterCard | null;
  fielderEntries: FielderDefenseEntry[];
}

const POSITION_DEF_WEIGHTS: Record<string, { def: number; err: number }> = {
  SS: { def: 1.55, err: 1.4 },
  '2B': { def: 1.35, err: 1.2 },
  C: { def: 1.2, err: 0.75 },
  OF1: { def: 1.15, err: 0.65 },
  OF2: { def: 1.15, err: 0.65 },
  OF3: { def: 1.15, err: 0.65 },
  '3B': { def: 1.0, err: 1.3 },
  '1B': { def: 0.65, err: 1.0 },
};

export function scoreToRank(score: number): RankLetter {
  if (score >= 90) return 'S';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B';
  if (score >= 60) return 'C';
  if (score >= 50) return 'D';
  if (score >= 40) return 'E';
  if (score >= 20) return 'F';
  return 'G';
}

export function evaluateTeamDefense(team: TeamRoster): TeamDefenseMetrics {
  const fieldSlots: RosterSlotKey[] = ['C', '1B', '2B', '3B', 'SS', 'OF1', 'OF2', 'OF3'];
  const fielderEntries: FielderDefenseEntry[] = [];
  for (const slot of fieldSlots) {
    const c = team.slots[slot];
    if (c && c.kind === 'batter') {
      const w = POSITION_DEF_WEIGHTS[slot] ?? { def: 1.0, err: 1.0 };
      fielderEntries.push({ slot, card: c, defWeight: w.def, errWeight: w.err });
    }
  }

  if (fielderEntries.length === 0) {
    return {
      weightedDef: 55,
      weightedField: 55,
      overallDefense: 55,
      defenseRank: 'D',
      babipMod: 0,
      errorRate: 0.015,
      dpRate: 0.14,
      catcherSbMod: 0,
      catcherLeadMod: 0,
      ofArmMod: 0,
      catcher: null,
      fielderEntries: [],
    };
  }

  const totalDefW = fielderEntries.reduce((s, e) => s + e.defWeight, 0);
  const weightedDef =
    fielderEntries.reduce((s, e) => s + e.card.simProfile.defenseScore * e.defWeight, 0) /
    totalDefW;
  const weightedField =
    fielderEntries.reduce((s, e) => s + e.card.simProfile.fieldingScore * e.defWeight, 0) /
    totalDefW;
  const overallDefense = Math.round(weightedDef * 0.68 + weightedField * 0.32);

  // Infield defense (SS/2B heaviest for double plays)
  const infieldWeights: Partial<Record<RosterSlotKey, number>> = {
    SS: 1.6,
    '2B': 1.4,
    '3B': 0.9,
    '1B': 0.6,
  };
  const infieldEntries = fielderEntries.filter((e) => infieldWeights[e.slot]);
  const infTotalW = infieldEntries.reduce((s, e) => s + (infieldWeights[e.slot] ?? 0), 0);
  const infieldDef =
    infTotalW > 0
      ? infieldEntries.reduce(
          (s, e) => s + e.card.simProfile.defenseScore * (infieldWeights[e.slot] ?? 0),
          0,
        ) / infTotalW
      : weightedDef;

  // Catcher framing/lead & steal suppression
  const catcherCard = team.slots.C;
  const catcher = catcherCard && catcherCard.kind === 'batter' ? catcherCard : null;
  const catcherDef = catcher ? catcher.simProfile.defenseScore : 55;
  const catcherField = catcher ? catcher.simProfile.fieldingScore : 55;

  // Outfield arm (average defense score of OF1..OF3)
  const ofEntries = fielderEntries.filter((e) => e.slot.startsWith('OF'));
  const avgOfDef =
    ofEntries.length > 0
      ? ofEntries.reduce((s, e) => s + e.card.simProfile.defenseScore, 0) / ofEntries.length
      : weightedDef;

  return {
    weightedDef,
    weightedField,
    overallDefense,
    defenseRank: scoreToRank(overallDefense),
    babipMod: clamp(((55 - weightedDef) / 40) * 0.03, -0.032, 0.032),
    errorRate: clamp(0.015 - ((weightedField - 55) / 45) * 0.009, 0.004, 0.028),
    dpRate: clamp(0.14 + ((infieldDef - 55) / 45) * 0.055, 0.09, 0.21),
    catcherSbMod: clamp(((55 - catcherDef) / 45) * 0.16, -0.18, 0.15),
    catcherLeadMod: clamp((((catcherDef + catcherField) / 2 - 55) / 45) * 0.009, -0.009, 0.009),
    ofArmMod: clamp(((55 - avgOfDef) / 45) * 0.1, -0.11, 0.11),
    catcher,
    fielderEntries,
  };
}

function pickWeightedFielder(
  entries: FielderDefenseEntry[],
  weightFn: (entry: FielderDefenseEntry) => number,
  rng: () => number,
): BatterCard | null {
  if (entries.length === 0) return null;
  const weights = entries.map((e) => Math.max(0.01, weightFn(e)));
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rng() * total;
  for (let i = 0; i < entries.length; i++) {
    r -= weights[i];
    if (r <= 0) return entries[i].card;
  }
  return entries[entries.length - 1].card;
}

function finalizeRates(state: SeasonState) {
  for (const b of Object.values(state.batterStats)) {
    b.avg = b.ab > 0 ? b.h / b.ab : 0;
    b.obp = b.pa > 0 ? (b.h + b.bb) / b.pa : 0;
    const tb = b.h + b.doubles + b.triples * 2 + b.hr * 3;
    b.slg = b.ab > 0 ? tb / b.ab : 0;
    b.ops = b.obp + b.slg;
  }
  for (const p of Object.values(state.pitcherStats)) {
    p.ip = p.outs / 3;
    p.era = p.outs > 0 ? (p.er * 27) / p.outs : 0;
    p.whip = p.outs > 0 ? ((p.h + p.bb) * 3) / p.outs : 0;
    p.k9 = p.outs > 0 ? (p.so * 27) / p.outs : 0;
  }
}

interface ActiveRunner {
  batterId: string;
  responsiblePitcherId: string;
  isEarned: boolean;
}

interface PitcherAppearance {
  card: PitcherCard;
  outs: number;
  er: number;
  r: number;
  isStarter: boolean;
  enteredLead: number; // teamScore - oppScore when entered
  enteredInning: number;
}

function simulateSingleGame(
  state: SeasonState,
  awayTeam: TeamRoster,
  homeTeam: TeamRoster,
  day: number,
  gameNumber: number,
  rng: () => number,
): GameResult {
  const awayLineup = awayTeam.battingOrder
    .map((s) => awayTeam.slots[s])
    .filter((c): c is BatterCard => Boolean(c && c.kind === 'batter'));
  const homeLineup = homeTeam.battingOrder
    .map((s) => homeTeam.slots[s])
    .filter((c): c is BatterCard => Boolean(c && c.kind === 'batter'));

  const awayDef = evaluateTeamDefense(awayTeam);
  const homeDef = evaluateTeamDefense(homeTeam);

  const pickStarter = (team: TeamRoster): PitcherCard => {
    const idx = state.rotationIndex[team.teamId] % Math.max(1, team.rotationOrder.length);
    state.rotationIndex[team.teamId] = idx + 1;
    const slot = team.rotationOrder[idx];
    return team.slots[slot] as PitcherCard;
  };

  const awayStarter = pickStarter(awayTeam);
  const homeStarter = pickStarter(homeTeam);

  // Record games played for batters
  for (const b of awayLineup) state.batterStats[b.id].g++;
  for (const b of homeLineup) state.batterStats[b.id].g++;

  const getBullpen = (team: TeamRoster): PitcherCard[] =>
    team.bullpenOrder
      .map((s) => team.slots[s])
      .filter((c): c is PitcherCard => Boolean(c && c.kind === 'pitcher'));

  const getCloser = (team: TeamRoster): PitcherCard =>
    team.slots[team.closerSlot] as PitcherCard;

  const awayBullpen = getBullpen(awayTeam);
  const homeBullpen = getBullpen(homeTeam);
  const awayCloser = getCloser(awayTeam);
  const homeCloser = getCloser(homeTeam);

  const awayApps: PitcherAppearance[] = [
    {
      card: awayStarter,
      outs: 0,
      er: 0,
      r: 0,
      isStarter: true,
      enteredLead: 0,
      enteredInning: 1,
    },
  ];
  const homeApps: PitcherAppearance[] = [
    {
      card: homeStarter,
      outs: 0,
      er: 0,
      r: 0,
      isStarter: true,
      enteredLead: 0,
      enteredInning: 1,
    },
  ];

  const usedAwayIds = new Set<string>([awayStarter.id]);
  const usedHomeIds = new Set<string>([homeStarter.id]);

  state.pitcherStats[awayStarter.id].g++;
  state.pitcherStats[awayStarter.id].gs++;
  state.pitcherStats[homeStarter.id].g++;
  state.pitcherStats[homeStarter.id].gs++;

  let awayScore = 0;
  let homeScore = 0;
  let awayBatIdx = 0;
  let homeBatIdx = 0;
  const awayLine: number[] = [];
  const homeLine: number[] = [];

  // Track pitcher of record for W/L
  let winCandidateAway: string | null = null;
  let winCandidateHome: string | null = null;
  let lossCandidateAway: string | null = null;
  let lossCandidateHome: string | null = null;

  let walkOffPlayer: string | null = null;
  let walkOffType: string | null = null;
  const finePlayHighlights: string[] = [];

  const chooseReliever = (
    team: TeamRoster,
    bullpen: PitcherCard[],
    closer: PitcherCard,
    usedIds: Set<string>,
    lead: number,
    inning: number,
    currentApp: PitcherAppearance,
  ): PitcherCard => {
    // 9th+ inning save situation -> closer
    if (inning >= 9 && lead >= 1 && lead <= 3 && !usedIds.has(closer.id)) {
      return closer;
    }
    if (inning >= 10 && lead === 0 && !usedIds.has(closer.id)) {
      return closer;
    }

    const available = bullpen.filter((p) => !usedIds.has(p.id));
    if (available.length === 0) {
      if (!usedIds.has(closer.id)) return closer;
      return currentApp.card;
    }

    // Close/leading game favors RP1/RP2 (setup); trailing/blowout favors RP3/RP4
    const ordered =
      lead >= -1 && lead <= 3
        ? available
        : [...available].reverse();

    // Prefer less fatigued arm
    ordered.sort(
      (a, b) => (state.rpConsecutive[a.id] ?? 0) - (state.rpConsecutive[b.id] ?? 0),
    );
    return ordered[0] ?? (team.slots[team.closerSlot] as PitcherCard);
  };

  const maybeChangePitcher = (
    team: TeamRoster,
    apps: PitcherAppearance[],
    bullpen: PitcherCard[],
    closer: PitcherCard,
    usedIds: Set<string>,
    lead: number,
    inning: number,
    isStartOfInning: boolean,
  ): PitcherAppearance => {
    const curr = apps[apps.length - 1];
    const shouldPullStarter =
      curr.isStarter &&
      ((isStartOfInning && curr.outs >= curr.card.simProfile.targetOuts) ||
        (curr.er >= 5 && curr.outs <= 12) ||
        (isStartOfInning && inning >= 7 && Math.abs(lead) <= 3 && curr.outs >= 18) ||
        (inning >= 9 && lead >= 1 && lead <= 3 && curr.outs >= 24 && !usedIds.has(closer.id)));

    const shouldPullReliever =
      !curr.isStarter &&
      isStartOfInning &&
      ((inning >= 9 && lead >= 1 && lead <= 3 && curr.card.id !== closer.id && !usedIds.has(closer.id)) ||
        curr.outs >= 4 ||
        (curr.er >= 3 && curr.outs >= 1));

    if (!shouldPullStarter && !shouldPullReliever) return curr;

    const nextPitcher = chooseReliever(team, bullpen, closer, usedIds, lead, inning, curr);
    if (nextPitcher.id === curr.card.id) return curr;

    usedIds.add(nextPitcher.id);
    state.pitcherStats[nextPitcher.id].g++;
    const app: PitcherAppearance = {
      card: nextPitcher,
      outs: 0,
      er: 0,
      r: 0,
      isStarter: false,
      enteredLead: lead,
      enteredInning: inning,
    };
    apps.push(app);
    return app;
  };

  const maxInnings = 12;

  for (let inning = 1; inning <= maxInnings; inning++) {
    // --- TOP HALF (Away bats, Home pitches) ---
    let hApp = maybeChangePitcher(
      homeTeam,
      homeApps,
      homeBullpen,
      homeCloser,
      usedHomeIds,
      homeScore - awayScore,
      inning,
      true,
    );
    const topResult = playHalfInning({
      state,
      lineup: awayLineup,
      batIdx: awayBatIdx,
      defense: homeDef,
      pitchTeam: homeTeam,
      apps: homeApps,
      bullpen: homeBullpen,
      closer: homeCloser,
      usedIds: usedHomeIds,
      currentApp: hApp,
      inning,
      isBottom: false,
      battingScore: awayScore,
      pitchingScore: homeScore,
      maybeChangePitcher,
      rng,
      onFinePlay: (msg) => {
        if (finePlayHighlights.length < 1) finePlayHighlights.push(msg);
      },
      onRunScored: (isWalkOff) => {
        void isWalkOff;
      },
    });
    awayBatIdx = topResult.nextBatIdx;
    const prevAwayScore = awayScore;
    awayScore += topResult.runs;
    awayLine.push(topResult.runs);

    if (prevAwayScore <= homeScore && awayScore > homeScore) {
      winCandidateAway = awayApps[awayApps.length - 1].card.id;
      lossCandidateHome = topResult.responsiblePitcherForGoAhead;
      winCandidateHome = null;
      lossCandidateAway = null;
    } else if (prevAwayScore < homeScore && awayScore === homeScore) {
      winCandidateHome = null;
      lossCandidateAway = null;
    }

    // If home already leads after top of 9th+, game over!
    if (inning >= 9 && homeScore > awayScore) {
      homeLine.push(0); // mark X visually as 0 in numeric line; innings=inning
      break;
    }

    // --- BOTTOM HALF (Home bats, Away pitches) ---
    let aApp = maybeChangePitcher(
      awayTeam,
      awayApps,
      awayBullpen,
      awayCloser,
      usedAwayIds,
      awayScore - homeScore,
      inning,
      true,
    );
    const botResult = playHalfInning({
      state,
      lineup: homeLineup,
      batIdx: homeBatIdx,
      defense: awayDef,
      pitchTeam: awayTeam,
      apps: awayApps,
      bullpen: awayBullpen,
      closer: awayCloser,
      usedIds: usedAwayIds,
      currentApp: aApp,
      inning,
      isBottom: true,
      battingScore: homeScore,
      pitchingScore: awayScore,
      maybeChangePitcher,
      rng,
      onFinePlay: (msg) => {
        if (finePlayHighlights.length < 1) finePlayHighlights.push(msg);
      },
      onRunScored: () => {},
    });
    homeBatIdx = botResult.nextBatIdx;
    const prevHomeScore = homeScore;
    homeScore += botResult.runs;
    homeLine.push(botResult.runs);

    if (prevHomeScore <= awayScore && homeScore > awayScore) {
      winCandidateHome = homeApps[homeApps.length - 1].card.id;
      lossCandidateAway = botResult.responsiblePitcherForGoAhead;
      winCandidateAway = null;
      lossCandidateHome = null;
      if (inning >= 9 && botResult.walkOffInfo) {
        walkOffPlayer = botResult.walkOffInfo.batterName;
        walkOffType = botResult.walkOffInfo.type;
      }
    } else if (prevHomeScore < awayScore && homeScore === awayScore) {
      winCandidateAway = null;
      lossCandidateHome = null;
    }

    if (inning >= 9 && homeScore !== awayScore) {
      break;
    }
  }

  // Update consecutive appearance tracking for relievers
  const allRelieverIds = [
    ...awayBullpen.map((p) => p.id),
    awayCloser.id,
    ...homeBullpen.map((p) => p.id),
    homeCloser.id,
  ];
  for (const rid of allRelieverIds) {
    if (usedAwayIds.has(rid) || usedHomeIds.has(rid)) {
      state.rpConsecutive[rid] = (state.rpConsecutive[rid] ?? 0) + 1;
    } else {
      state.rpConsecutive[rid] = 0;
    }
  }

  // Record team W/L/T
  const homeRec = state.teamRecords[homeTeam.teamId];
  const awayRec = state.teamRecords[awayTeam.teamId];
  homeRec.rs += homeScore;
  homeRec.ra += awayScore;
  awayRec.rs += awayScore;
  awayRec.ra += homeScore;

  let winPitcherName: string | null = null;
  let lossPitcherName: string | null = null;
  let savePitcherName: string | null = null;

  const awardSaveAndHolds = (winApps: PitcherAppearance[], winPitcherId: string | null) => {
    const lastApp = winApps[winApps.length - 1];
    if (
      lastApp &&
      !lastApp.isStarter &&
      lastApp.card.id !== winPitcherId &&
      lastApp.enteredLead >= 1 &&
      lastApp.enteredLead <= 3 &&
      lastApp.outs >= 3
    ) {
      state.pitcherStats[lastApp.card.id].sv++;
      savePitcherName = lastApp.card.name;
    }
    for (let i = 1; i < winApps.length - 1; i++) {
      const app = winApps[i];
      if (
        app.card.id !== winPitcherId &&
        app.enteredLead >= 1 &&
        app.enteredLead <= 3 &&
        app.outs >= 1
      ) {
        state.pitcherStats[app.card.id].hld++;
      }
    }
  };

  if (homeScore > awayScore) {
    homeRec.w++;
    awayRec.l++;
    homeRec.last10.push('W');
    awayRec.last10.push('L');
    const wpId = winCandidateHome ?? homeApps[homeApps.length - 1].card.id;
    const lpId = lossCandidateAway ?? awayApps[0].card.id;
    state.pitcherStats[wpId].w++;
    state.pitcherStats[lpId].l++;
    winPitcherName = state.pitcherStats[wpId].playerName;
    lossPitcherName = state.pitcherStats[lpId].playerName;
    awardSaveAndHolds(homeApps, wpId);
  } else if (awayScore > homeScore) {
    awayRec.w++;
    homeRec.l++;
    awayRec.last10.push('W');
    homeRec.last10.push('L');
    const wpId = winCandidateAway ?? awayApps[awayApps.length - 1].card.id;
    const lpId = lossCandidateHome ?? homeApps[0].card.id;
    state.pitcherStats[wpId].w++;
    state.pitcherStats[lpId].l++;
    winPitcherName = state.pitcherStats[wpId].playerName;
    lossPitcherName = state.pitcherStats[lpId].playerName;
    awardSaveAndHolds(awayApps, wpId);
  } else {
    homeRec.t++;
    awayRec.t++;
    homeRec.last10.push('T');
    awayRec.last10.push('T');
  }
  if (homeRec.last10.length > 10) homeRec.last10.shift();
  if (awayRec.last10.length > 10) awayRec.last10.shift();

  // Build concise highlight logs
  const highlights: string[] = [];
  if (walkOffPlayer && walkOffType) {
    highlights.push(
      `【サヨナラ】${homeTeam.teamName} ${walkOffPlayer} が劇的${walkOffType}！`,
    );
  } else if (homeScore === 0 && homeApps.length === 1 && awayApps.length === 1 && awayApps[0].outs >= 27) {
    highlights.push(`【完封】${awayStarter.name}（${awayTeam.teamName}）が見事な完封勝利！`);
  } else if (awayScore === 0 && homeApps.length === 1 && homeApps[0].outs >= 27) {
    highlights.push(`【完封】${homeStarter.name}（${homeTeam.teamName}）が見事な完封勝利！`);
  } else if (Math.abs(homeScore - awayScore) >= 8) {
    const winner = homeScore > awayScore ? homeTeam.teamName : awayTeam.teamName;
    highlights.push(`【大勝】${winner} 打線が大爆発（${awayScore}-${homeScore}）`);
  } else if (awayLine.length >= 11) {
    highlights.push(`【延長戦】${awayLine.length}回の熱闘 ${awayTeam.teamName} ${awayScore}-${homeScore} ${homeTeam.teamName}`);
  } else if (finePlayHighlights.length > 0 && Math.abs(homeScore - awayScore) <= 2) {
    highlights.push(finePlayHighlights[0]);
  }

  return {
    gameNumber,
    day,
    homeTeamId: homeTeam.teamId,
    awayTeamId: awayTeam.teamId,
    homeTeamName: homeTeam.teamName,
    awayTeamName: awayTeam.teamName,
    homeScore,
    awayScore,
    innings: awayLine.length,
    homeLine,
    awayLine,
    winPitcherName,
    lossPitcherName,
    savePitcherName,
    highlights,
  };
}

interface HalfInningArgs {
  state: SeasonState;
  lineup: BatterCard[];
  batIdx: number;
  defense: TeamDefenseMetrics;
  pitchTeam: TeamRoster;
  apps: PitcherAppearance[];
  bullpen: PitcherCard[];
  closer: PitcherCard;
  usedIds: Set<string>;
  currentApp: PitcherAppearance;
  inning: number;
  isBottom: boolean;
  battingScore: number;
  pitchingScore: number;
  maybeChangePitcher: (
    team: TeamRoster,
    apps: PitcherAppearance[],
    bullpen: PitcherCard[],
    closer: PitcherCard,
    usedIds: Set<string>,
    lead: number,
    inning: number,
    isStartOfInning: boolean,
  ) => PitcherAppearance;
  rng: () => number;
  onFinePlay: (msg: string) => void;
  onRunScored: (isWalkOff: boolean) => void;
}

function playHalfInning(args: HalfInningArgs): {
  runs: number;
  nextBatIdx: number;
  responsiblePitcherForGoAhead: string;
  walkOffInfo: { batterName: string; type: string } | null;
} {
  const { state, lineup, defense, pitchTeam, apps, bullpen, closer, usedIds, inning, isBottom, rng } = args;
  let batIdx = args.batIdx;
  let app = args.currentApp;
  let outs = 0;
  let runs = 0;
  let bases: (ActiveRunner | null)[] = [null, null, null]; // 0=1B, 1=2B, 2=3B
  let inningUnearned = false;
  let responsibleForGoAhead = app.card.id;
  let walkOffInfo: { batterName: string; type: string } | null = null;

  const creditRun = (runner: ActiveRunner) => {
    runs++;
    state.batterStats[runner.batterId].r++;
    state.pitcherStats[runner.responsiblePitcherId].r++;
    const pApp = apps.find((a) => a.card.id === runner.responsiblePitcherId);
    if (pApp) pApp.r++;
    if (runner.isEarned && !inningUnearned) {
      state.pitcherStats[runner.responsiblePitcherId].er++;
      if (pApp) pApp.er++;
    }
    if (args.battingScore + runs > args.pitchingScore) {
      responsibleForGoAhead = runner.responsiblePitcherId;
    }
  };

  while (outs < 3) {
    // Mid-inning hook if pitcher gets shelled
    if (app.er >= 5 && app.outs <= 12) {
      app = args.maybeChangePitcher(
        pitchTeam,
        apps,
        bullpen,
        closer,
        usedIds,
        args.pitchingScore - (args.battingScore + runs),
        inning,
        false,
      );
    }

    const batter = lineup[batIdx % lineup.length];
    batIdx++;
    const bStat = state.batterStats[batter.id];
    const pStat = state.pitcherStats[app.card.id];

    // Stolen base check if runner on 1B and 2B empty (catcher defense suppresses success rate)
    if (bases[0] && !bases[1] && outs < 2) {
      const rStat = state.batterStats[bases[0].batterId];
      const runnerCard = lineup.find((c) => c.id === bases[0]!.batterId);
      if (runnerCard && rng() < runnerCard.simProfile.sbAttemptRate) {
        const adjSbSuccess = clamp(
          runnerCard.simProfile.sbSuccessRate + defense.catcherSbMod,
          0.3,
          0.94,
        );
        if (rng() < adjSbSuccess) {
          rStat.sb++;
          bases[1] = bases[0];
          bases[0] = null;
        } else {
          rStat.cs++;
          if (defense.catcher && state.batterStats[defense.catcher.id]) {
            state.batterStats[defense.catcher.id].savedHits++;
          }
          bases[0] = null;
          outs++;
          app.outs++;
          pStat.outs++;
          if (outs >= 3) break;
        }
      }
    }

    // Plate appearance Log5 probabilities (+ catcher framing/lead modifier)
    const bp = batter.simProfile;
    const pp = app.card.simProfile;
    const clutchEdge =
      inning >= 9 && !app.isStarter && Math.abs(args.pitchingScore - args.battingScore) <= 3
        ? pp.clutchBonus
        : 0;

    const pK = clamp(
      log5(bp.kRate, pp.kRate, LG_K_RATE) + clutchEdge + defense.catcherLeadMod,
      0.03,
      0.52,
    );
    const pBB = clamp(
      log5(bp.bbRate, pp.bbRate, LG_BB_RATE) - clutchEdge * 0.5 - defense.catcherLeadMod * 0.6,
      0.01,
      0.3,
    );
    const pHR = clamp(log5(bp.hrRate, pp.hrRate, LG_HR_RATE) - clutchEdge * 0.3, 0.002, 0.14);
    const baseBABIP = clamp(log5(bp.babipRate, pp.babipRate, LG_BABIP), 0.19, 0.42);
    const pBABIP = clamp(baseBABIP + defense.babipMod, 0.17, 0.43);

    bStat.pa++;
    const roll = rng();

    let hitType: 'HR' | '3B' | '2B' | '1B' | null = null;
    if (roll < pK) {
      bStat.ab++;
      bStat.so++;
      pStat.so++;
      outs++;
      app.outs++;
      pStat.outs++;
    } else if (roll < pK + pBB) {
      bStat.bb++;
      pStat.bb++;
      const runner: ActiveRunner = {
        batterId: batter.id,
        responsiblePitcherId: app.card.id,
        isEarned: true,
      };
      if (bases[0] && bases[1] && bases[2]) {
        creditRun(bases[2]);
        bStat.rbi++;
        bases[2] = bases[1];
        bases[1] = bases[0];
        bases[0] = runner;
      } else if (bases[0] && bases[1]) {
        bases[2] = bases[1];
        bases[1] = bases[0];
        bases[0] = runner;
      } else if (bases[0]) {
        bases[1] = bases[0];
        bases[0] = runner;
      } else {
        bases[0] = runner;
      }
    } else if (roll < pK + pBB + pHR) {
      hitType = 'HR';
      bStat.ab++;
      bStat.h++;
      bStat.hr++;
      pStat.h++;
      pStat.hr++;
      let rbi = 1;
      for (let i = 2; i >= 0; i--) {
        if (bases[i]) {
          creditRun(bases[i]!);
          rbi++;
          bases[i] = null;
        }
      }
      creditRun({
        batterId: batter.id,
        responsiblePitcherId: app.card.id,
        isEarned: true,
      });
      bStat.rbi += rbi;
    } else {
      // Ball in play
      bStat.ab++;
      const bipRoll = rng();
      if (bipRoll < pBABIP) {
        const typeRoll = rng();
        bStat.h++;
        pStat.h++;
        const runner: ActiveRunner = {
          batterId: batter.id,
          responsiblePitcherId: app.card.id,
          isEarned: true,
        };
        if (typeRoll < bp.tripleShare) {
          hitType = '3B';
          bStat.triples++;
          for (let i = 2; i >= 0; i--) {
            if (bases[i]) {
              creditRun(bases[i]!);
              bStat.rbi++;
              bases[i] = null;
            }
          }
          bases[2] = runner;
        } else if (typeRoll < bp.tripleShare + bp.doubleShare) {
          hitType = '2B';
          bStat.doubles++;
          if (bases[2]) {
            creditRun(bases[2]);
            bStat.rbi++;
            bases[2] = null;
          }
          if (bases[1]) {
            creditRun(bases[1]);
            bStat.rbi++;
            bases[1] = null;
          }
          if (bases[0]) {
            const firstRunnerCard = lineup.find((c) => c.id === bases[0]!.batterId);
            const scoreChance = clamp(
              0.42 + ((firstRunnerCard?.simProfile.speedScore ?? 50) - 50) * 0.005 + defense.ofArmMod,
              0.18,
              0.78,
            );
            if (rng() < scoreChance) {
              creditRun(bases[0]);
              bStat.rbi++;
            } else {
              bases[2] = bases[0];
            }
            bases[0] = null;
          }
          bases[1] = runner;
        } else {
          hitType = '1B';
          if (bases[2]) {
            creditRun(bases[2]);
            bStat.rbi++;
            bases[2] = null;
          }
          if (bases[1]) {
            const secondRunnerCard = lineup.find((c) => c.id === bases[1]!.batterId);
            const scoreChance = clamp(
              0.56 + ((secondRunnerCard?.simProfile.speedScore ?? 50) - 50) * 0.005 + defense.ofArmMod,
              0.28,
              0.88,
            );
            if (rng() < scoreChance) {
              creditRun(bases[1]);
              bStat.rbi++;
            } else {
              bases[2] = bases[1];
            }
            bases[1] = null;
          }
          if (bases[0]) {
            const firstRunnerCard = lineup.find((c) => c.id === bases[0]!.batterId);
            const advChance = clamp(
              0.25 + ((firstRunnerCard?.simProfile.speedScore ?? 50) - 50) * 0.004 + defense.ofArmMod,
              0.08,
              0.6,
            );
            if (!bases[2] && rng() < advChance) {
              bases[2] = bases[0];
            } else {
              bases[1] = bases[0];
            }
            bases[0] = null;
          }
          bases[0] = runner;
        }
      } else if (bipRoll < baseBABIP) {
        // Hit robbed by superior team defense -> Fine Play!
        const savior = pickWeightedFielder(
          defense.fielderEntries,
          (e) => e.defWeight * Math.max(8, e.card.simProfile.defenseScore - 30),
          rng,
        );
        if (savior && state.batterStats[savior.id]) {
          state.batterStats[savior.id].savedHits++;
          if (
            inning >= 7 &&
            (bases[1] || bases[2]) &&
            Math.abs(args.pitchingScore - args.battingScore) <= 2 &&
            rng() < 0.08
          ) {
            args.onFinePlay(
              `【好守】${pitchTeam.teamName} ${savior.name} が${inning}回のピンチで安打を奪うファインプレー！`,
            );
          }
        }
        outs++;
        app.outs++;
        pStat.outs++;
      } else if (rng() < defense.errorRate) {
        // Weighted individual error attribution (low fielding players commit more errors)
        const errFielder = pickWeightedFielder(
          defense.fielderEntries,
          (e) => e.errWeight * Math.pow(Math.max(5, 105 - e.card.simProfile.fieldingScore), 1.4),
          rng,
        );
        if (errFielder && state.batterStats[errFielder.id]) {
          state.batterStats[errFielder.id].e++;
        }
        if (outs === 2) inningUnearned = true;
        if (bases[2]) {
          creditRun(bases[2]);
          bases[2] = null;
        }
        if (bases[1]) {
          bases[2] = bases[1];
          bases[1] = null;
        }
        if (bases[0]) {
          bases[1] = bases[0];
        }
        bases[0] = {
          batterId: batter.id,
          responsiblePitcherId: app.card.id,
          isEarned: false,
        };
      } else {
        // Out (small chance of sacrifice fly or infield-defense-driven double play)
        outs++;
        app.outs++;
        pStat.outs++;
        if (outs < 3 && bases[2] && rng() < 0.28) {
          creditRun(bases[2]);
          bStat.rbi++;
          bases[2] = null;
        } else if (outs < 3 && bases[0] && rng() < defense.dpRate) {
          // Double play
          bases[0] = null;
          outs++;
          app.outs++;
          pStat.outs++;
        }
      }
    }

    // Immediate walk-off check in bottom of 9th+
    if (isBottom && inning >= 9 && args.battingScore + runs > args.pitchingScore) {
      walkOffInfo = {
        batterName: batter.name,
        type: hitType === 'HR' ? 'サヨナラ本塁打' : 'サヨナラ打',
      };
      break;
    }
  }

  return {
    runs,
    nextBatIdx: batIdx,
    responsiblePitcherForGoAhead: responsibleForGoAhead,
    walkOffInfo,
  };
}

export function advanceSeasonDays(
  state: SeasonState,
  daysToAdvance: number,
  rng: () => number = Math.random,
): SeasonState {
  if (state.isComplete || state.activeForeignDraft || daysToAdvance <= 0) return state;

  let targetDay = Math.min(state.totalDays, state.nextDayIndex + daysToAdvance);
  // Stop cleanly at the next uncompleted mandatory foreign draft checkpoint (Day 50 / Day 95)
  const nextCheckpoint = state.foreignDraftCheckpoints
    .filter((cp) => !state.completedForeignDrafts.includes(cp) && cp > state.nextDayIndex)
    .sort((a, b) => a - b)[0];
  if (nextCheckpoint !== undefined && targetDay > nextCheckpoint) {
    targetDay = nextCheckpoint;
  }
  const teamMap = new Map(state.teams.map((t) => [t.teamId, t]));

  const nextState: SeasonState = {
    ...state,
    games: [...state.games],
    batterStats: Object.fromEntries(
      Object.entries(state.batterStats).map(([k, v]) => [k, { ...v }]),
    ),
    pitcherStats: Object.fromEntries(
      Object.entries(state.pitcherStats).map(([k, v]) => [k, { ...v }]),
    ),
    teamRecords: Object.fromEntries(
      Object.entries(state.teamRecords).map(([k, v]) => [
        k,
        { ...v, last10: [...v.last10] },
      ]),
    ),
    rotationIndex: { ...state.rotationIndex },
    rpConsecutive: { ...state.rpConsecutive },
    recentHighlights: [...state.recentHighlights],
  };

  const matchups = nextState.schedule.filter(
    (m) => m.day > state.nextDayIndex && m.day <= targetDay,
  );

  for (const m of matchups) {
    const away = teamMap.get(m.awayTeamId);
    const home = teamMap.get(m.homeTeamId);
    if (!away || !home) continue;
    const result = simulateSingleGame(
      nextState,
      away,
      home,
      m.day,
      nextState.games.length + 1,
      rng,
    );
    nextState.games.push(result);
    for (const h of result.highlights) {
      nextState.recentHighlights.unshift({ day: m.day, text: h });
    }
  }

  if (nextState.recentHighlights.length > 40) {
    nextState.recentHighlights = nextState.recentHighlights.slice(0, 40);
  }

  finalizeRates(nextState);
  nextState.nextDayIndex = targetDay;
  nextState.isComplete = targetDay >= nextState.totalDays;
  return nextState;
}

export function getStandings(state: SeasonState): TeamStanding[] {
  const rows: TeamStanding[] = state.teams.map((team) => {
    const rec = state.teamRecords[team.teamId];
    const g = rec.w + rec.l + rec.t;
    const dec = rec.w + rec.l;
    const winPct = dec > 0 ? rec.w / dec : 0;

    const teamBatters = Object.values(state.batterStats).filter(
      (b) => b.teamId === team.teamId,
    );
    const teamPitchers = Object.values(state.pitcherStats).filter(
      (p) => p.teamId === team.teamId,
    );

    const ab = teamBatters.reduce((s, b) => s + b.ab, 0);
    const h = teamBatters.reduce((s, b) => s + b.h, 0);
    const hr = teamBatters.reduce((s, b) => s + b.hr, 0);
    const sb = teamBatters.reduce((s, b) => s + b.sb, 0);
    const errors = teamBatters.reduce((s, b) => s + b.e, 0);
    const savedHits = teamBatters.reduce((s, b) => s + b.savedHits, 0);
    const er = teamPitchers.reduce((s, p) => s + p.er, 0);
    const outs = teamPitchers.reduce((s, p) => s + p.outs, 0);
    const defMetrics = evaluateTeamDefense(team);

    return {
      teamId: team.teamId,
      teamName: team.teamName,
      isHuman: team.isHuman,
      accentColor: team.accentColor,
      g,
      w: rec.w,
      l: rec.l,
      t: rec.t,
      winPct,
      gb: 0,
      rs: rec.rs,
      ra: rec.ra,
      runDiff: rec.rs - rec.ra,
      hr,
      sb,
      avg: ab > 0 ? h / ab : 0,
      era: outs > 0 ? (er * 27) / outs : 0,
      defenseScore: defMetrics.overallDefense,
      defenseRank: defMetrics.defenseRank,
      errors,
      savedHits,
      last10: rec.last10,
    };
  });

  rows.sort((a, b) => {
    if (b.winPct !== a.winPct) return b.winPct - a.winPct;
    return b.runDiff - a.runDiff;
  });

  const leader = rows[0];
  if (leader) {
    for (const r of rows) {
      r.gb = Math.max(0, (leader.w - r.w + (r.l - leader.l)) / 2);
    }
  }
  return rows;
}

export interface Leaderboards {
  avg: TitleEntry[];
  hr: TitleEntry[];
  rbi: TitleEntry[];
  sb: TitleEntry[];
  ops: TitleEntry[];
  era: TitleEntry[];
  w: TitleEntry[];
  so: TitleEntry[];
  sv: TitleEntry[];
  hld: TitleEntry[];
}

export function getLeaderboards(state: SeasonState): Leaderboards {
  const batters = Object.values(state.batterStats);
  const pitchers = Object.values(state.pitcherStats);

  // Dynamic qualified threshold proportional to days played (full season: PA>=443, IP>=143)
  const ratio = state.nextDayIndex / Math.max(1, state.totalDays);
  const minPa = Math.max(1, Math.floor(443 * ratio));
  const minOuts = Math.max(3, Math.floor(143 * 3 * ratio));

  const qualBatters = batters.filter((b) => b.pa >= minPa);
  const qualPitchers = pitchers.filter((p) => p.outs >= minOuts);

  const toBatterEntries = (
    list: BatterSeasonStats[],
    valFn: (b: BatterSeasonStats) => number,
    fmt: (v: number) => string,
    subFn: (b: BatterSeasonStats) => string,
  ): TitleEntry[] =>
    [...list]
      .sort((a, b) => valFn(b) - valFn(a))
      .slice(0, 5)
      .map((b, i) => ({
        rank: i + 1,
        playerName: b.playerName,
        year: b.year,
        origTeam: b.origTeam,
        teamId: b.teamId,
        teamName: b.teamName,
        cardId: b.cardId,
        value: valFn(b),
        displayValue: fmt(valFn(b)),
        subText: subFn(b),
      }));

  const toPitcherEntries = (
    list: PitcherSeasonStats[],
    valFn: (p: PitcherSeasonStats) => number,
    fmt: (v: number) => string,
    subFn: (p: PitcherSeasonStats) => string,
    asc = false,
  ): TitleEntry[] =>
    [...list]
      .sort((a, b) => (asc ? valFn(a) - valFn(b) : valFn(b) - valFn(a)))
      .slice(0, 5)
      .map((p, i) => ({
        rank: i + 1,
        playerName: p.playerName,
        year: p.year,
        origTeam: p.origTeam,
        teamId: p.teamId,
        teamName: p.teamName,
        cardId: p.cardId,
        value: valFn(p),
        displayValue: fmt(valFn(p)),
        subText: subFn(p),
      }));

  return {
    avg: toBatterEntries(
      qualBatters.length > 0 ? qualBatters : batters,
      (b) => b.avg,
      (v) => v.toFixed(3).replace(/^0/, ''),
      (b) => `${b.h}安打 / ${b.pa}打席`,
    ),
    hr: toBatterEntries(
      batters,
      (b) => b.hr,
      (v) => `${v}本`,
      (b) => `打率${b.avg.toFixed(3).replace(/^0/, '')} ${b.rbi}打点`,
    ),
    rbi: toBatterEntries(
      batters,
      (b) => b.rbi,
      (v) => `${v}点`,
      (b) => `${b.hr}本塁打`,
    ),
    sb: toBatterEntries(
      batters,
      (b) => b.sb,
      (v) => `${v}盗`,
      (b) => `成功率${b.sb + b.cs > 0 ? Math.round((b.sb / (b.sb + b.cs)) * 100) : 0}%`,
    ),
    ops: toBatterEntries(
      qualBatters.length > 0 ? qualBatters : batters,
      (b) => b.ops,
      (v) => v.toFixed(3),
      (b) => `出塁${b.obp.toFixed(3).replace(/^0/, '')} 長打${b.slg.toFixed(3).replace(/^0/, '')}`,
    ),
    era: toPitcherEntries(
      qualPitchers.length > 0 ? qualPitchers : pitchers.filter((p) => p.outs >= 9),
      (p) => p.era,
      (v) => v.toFixed(2),
      (p) => `${p.ip.toFixed(1)}回 ${p.w}勝${p.l}敗`,
      true,
    ),
    w: toPitcherEntries(
      pitchers,
      (p) => p.w,
      (v) => `${v}勝`,
      (p) => `${p.l}敗 防御率${p.era.toFixed(2)}`,
    ),
    so: toPitcherEntries(
      pitchers,
      (p) => p.so,
      (v) => `${v}奪`,
      (p) => `K/9 ${p.k9.toFixed(2)}`,
    ),
    sv: toPitcherEntries(
      pitchers,
      (p) => p.sv,
      (v) => `${v}S`,
      (p) => `防御率${p.era.toFixed(2)} ${p.g}登板`,
    ),
    hld: toPitcherEntries(
      pitchers,
      (p) => p.hld,
      (v) => `${v}H`,
      (p) => `防御率${p.era.toFixed(2)} ${p.g}登板`,
    ),
  };
}

export function pickSeasonMvp(state: SeasonState): {
  label: string;
  teamName: string;
  playerName: string;
  year: number;
  origTeam: string;
  detail: string;
} | null {
  const standings = getStandings(state);
  const champ = standings[0];
  if (!champ) return null;

  const teamBatters = Object.values(state.batterStats).filter(
    (b) => b.teamId === champ.teamId,
  );
  const teamPitchers = Object.values(state.pitcherStats).filter(
    (p) => p.teamId === champ.teamId,
  );

  const bestBat = [...teamBatters].sort(
    (a, b) => b.ops * 100 + b.hr * 1.5 + b.rbi * 0.4 - (a.ops * 100 + a.hr * 1.5 + a.rbi * 0.4),
  )[0];
  const bestPit = [...teamPitchers].sort(
    (a, b) => b.w * 8 + b.sv * 5 + (5 - b.era) * 6 - (a.w * 8 + a.sv * 5 + (5 - a.era) * 6),
  )[0];

  const batScore = bestBat ? bestBat.ops * 100 + bestBat.hr * 1.3 + bestBat.rbi * 0.3 : 0;
  const pitScore = bestPit ? bestPit.w * 9 + bestPit.sv * 5.5 + (4.5 - bestPit.era) * 7 : 0;

  if (bestBat && batScore >= pitScore) {
    return {
      label: 'MVP',
      teamName: champ.teamName,
      playerName: bestBat.playerName,
      year: bestBat.year,
      origTeam: bestBat.origTeam,
      detail: `打率${bestBat.avg.toFixed(3).replace(/^0/, '')} ${bestBat.hr}本 ${bestBat.rbi}打点 OPS ${bestBat.ops.toFixed(3)}`,
    };
  }
  if (bestPit) {
    return {
      label: 'MVP',
      teamName: champ.teamName,
      playerName: bestPit.playerName,
      year: bestPit.year,
      origTeam: bestPit.origTeam,
      detail: `${bestPit.w}勝${bestPit.l}敗 ${bestPit.sv > 0 ? `${bestPit.sv}S ` : ''}防御率${bestPit.era.toFixed(2)} ${bestPit.so}奪三振`,
    };
  }
  return null;
}

export function getBestNine(state: SeasonState): {
  posLabel: string;
  stats: BatterSeasonStats;
}[] {
  const batters = Object.values(state.batterStats);
  const score = (b: BatterSeasonStats) => b.ops * 120 + b.hr * 1.2 + b.rbi * 0.35 + b.sb * 0.5;
  const pickPos = (pos: string, count = 1, excludeIds = new Set<string>()) =>
    batters
      .filter((b) => b.primaryPos === pos && !excludeIds.has(b.cardId))
      .sort((a, b) => score(b) - score(a))
      .slice(0, count);

  const used = new Set<string>();
  const add = (posLabel: string, list: BatterSeasonStats[]) => {
    for (const s of list) used.add(s.cardId);
    return list.map((stats) => ({ posLabel, stats }));
  };

  return [
    ...add('捕手', pickPos('捕', 1, used)),
    ...add('一塁', pickPos('一', 1, used)),
    ...add('二塁', pickPos('二', 1, used)),
    ...add('三塁', pickPos('三', 1, used)),
    ...add('遊撃', pickPos('遊', 1, used)),
    ...add('外野', pickPos('外', 3, used)),
    ...add(
      'DH',
      [...batters]
        .filter((b) => !used.has(b.cardId))
        .sort((a, b) => score(b) - score(a))
        .slice(0, 1),
    ),
  ];
}

export function getGoldenGloves(state: SeasonState): {
  posLabel: string;
  stats: BatterSeasonStats;
  defenseScore: number;
  fieldingScore: number;
}[] {
  const slotToPos: { slot: RosterSlotKey; posLabel: string }[] = [
    { slot: 'C', posLabel: '捕手' },
    { slot: '1B', posLabel: '一塁' },
    { slot: '2B', posLabel: '二塁' },
    { slot: '3B', posLabel: '三塁' },
    { slot: 'SS', posLabel: '遊撃' },
    { slot: 'OF1', posLabel: '外野' },
    { slot: 'OF2', posLabel: '外野' },
    { slot: 'OF3', posLabel: '外野' },
  ];

  type Candidate = {
    posLabel: string;
    stats: BatterSeasonStats;
    defenseScore: number;
    fieldingScore: number;
    score: number;
  };

  const candidatesByPos = new Map<string, Candidate[]>();
  for (const team of state.teams) {
    for (const { slot, posLabel } of slotToPos) {
      const card = team.slots[slot];
      if (!card || card.kind !== 'batter') continue;
      const stats = state.batterStats[card.id];
      if (!stats) continue;
      const defenseScore = card.simProfile.defenseScore;
      const fieldingScore = card.simProfile.fieldingScore;
      const score = stats.savedHits * 2.5 + defenseScore * 0.8 + fieldingScore * 0.4 - stats.e * 1.8;
      const list = candidatesByPos.get(posLabel) ?? [];
      list.push({ posLabel, stats, defenseScore, fieldingScore, score });
      candidatesByPos.set(posLabel, list);
    }
  }

  const pick = (posLabel: string, count = 1) => {
    const list = candidatesByPos.get(posLabel) ?? [];
    list.sort((a, b) => b.score - a.score);
    return list.slice(0, count).map(({ posLabel: p, stats, defenseScore, fieldingScore }) => ({
      posLabel: p,
      stats,
      defenseScore,
      fieldingScore,
    }));
  };

  return [
    ...pick('捕手', 1),
    ...pick('一塁', 1),
    ...pick('二塁', 1),
    ...pick('三塁', 1),
    ...pick('遊撃', 1),
    ...pick('外野', 3),
  ];
}
