import type {
  DraftPickLog,
  DraftState,
  ForeignDraftEvent,
  GameConfig,
  PoolFilterConfig,
  SeasonState,
  TeamRoster,
  TeamStanding,
} from '../types/game';
import type { PlayerCard, RosterSlotKey } from '../types/player';
import { formatFilterSummary } from '../data/teams';
import { getStandings, pickSeasonMvp } from '../engine/simEngine';

const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
}

export function roomCodeToPeerId(code: string): string {
  return `yakyusim-${normalizeRoomCode(code)}`;
}

export function getRoomCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room');
  if (!raw) return null;
  const norm = normalizeRoomCode(raw);
  return norm.length >= 4 ? norm : null;
}

export function buildJoinUrl(code: string): string {
  if (typeof window === 'undefined') return `?room=${normalizeRoomCode(code)}`;
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', normalizeRoomCode(code));
  return url.toString();
}

export type RemoteScreen = 'setup' | 'draft' | 'lineup' | 'season' | 'awards';

export interface RemoteTeamInfo {
  teamId: string;
  teamName: string;
  isHuman: boolean;
  accentColor: string;
  assignedFranchiseId: string;
  connected: boolean;
  guestName?: string;
}

export interface RemoteDraftSnapshot {
  round: number;
  totalRounds: number;
  phase: DraftState['phase'];
  isHazureBid: boolean;
  mode: PoolFilterConfig['mode'];
  noDuplicatePlayer: boolean;
  pendingBidTeamIds: string[];
  /** ONLY teamIds that submitted — NEVER secret cardIds during bid_select! */
  submittedBidTeamIds: string[];
  activeWaiverTeamId: string | null;
  takenCardIds: Record<string, string>;
  usedPlayerKeys: Record<string, string[]>;
  rosters: Record<string, TeamRoster>;
  lastReveal: DraftState['lastReveal'];
  recentLogs: DraftPickLog[];
}

export interface RemoteSeasonSnapshot {
  nextDayIndex: number;
  totalDays: number;
  isComplete: boolean;
  standings: TeamStanding[];
  mvp: ReturnType<typeof pickSeasonMvp>;
  recentHighlights: { day: number; text: string }[];
  activeForeignDraft: ForeignDraftEvent | null;
  rosters?: Record<string, TeamRoster>;
}

export interface RemoteRoomSnapshot {
  roomCode: string;
  screen: RemoteScreen;
  filterSummary: string;
  teams: RemoteTeamInfo[];
  draft?: RemoteDraftSnapshot;
  season?: RemoteSeasonSnapshot;
  updatedAt: number;
}

export type HostToGuestMessage =
  | { type: 'STATE_SYNC'; snapshot: RemoteRoomSnapshot }
  | { type: 'POOL_SYNC'; poolVersion: number; cards: PlayerCard[] }
  | { type: 'CLAIM_ACK'; teamId: string; ok: boolean; reason?: string }
  | { type: 'ERROR_MSG'; message: string };

export type GuestToHostMessage =
  | { type: 'HELLO'; guestName?: string; reclaimTeamId?: string }
  | { type: 'CLAIM_TEAM'; teamId: string; guestName?: string }
  | { type: 'RENAME_TEAM'; teamId: string; name: string }
  | { type: 'SUBMIT_BID'; teamId: string; cardId: string }
  | { type: 'SUBMIT_WAIVER'; teamId: string; cardId: string }
  | {
      type: 'PICK_FOREIGN_DRAFT';
      teamId: string;
      cardId: string;
      replaceSlot: RosterSlotKey;
    }
  | {
      type: 'UPDATE_LINEUP';
      teamId: string;
      slots: Partial<Record<RosterSlotKey, PlayerCard>>;
      battingOrder: RosterSlotKey[];
      rotationOrder: RosterSlotKey[];
      bullpenOrder: RosterSlotKey[];
      closerSlot: RosterSlotKey;
    };

export interface BuildSnapshotParams {
  roomCode: string;
  screen: RemoteScreen;
  config: GameConfig;
  connectedTeamMap: Record<string, { peerId: string; guestName?: string }>;
  draft: DraftState | null;
  season: SeasonState | null;
}

export function buildRoomSnapshot({
  roomCode,
  screen,
  config,
  connectedTeamMap,
  draft,
  season,
}: BuildSnapshotParams): RemoteRoomSnapshot {
  const activeTeams = config.teams.slice(0, config.leagueSize);
  const teams: RemoteTeamInfo[] = activeTeams.map((t) => {
    const conn = connectedTeamMap[t.id];
    const rosterName = draft?.rosters[t.id]?.teamName ?? t.name;
    return {
      teamId: t.id,
      teamName: rosterName,
      isHuman: t.isHuman,
      accentColor: t.accentColor,
      assignedFranchiseId: t.assignedFranchiseId,
      connected: Boolean(conn),
      guestName: conn?.guestName,
    };
  });

  let draftSnap: RemoteDraftSnapshot | undefined;
  if (draft) {
    const activeWaiverTeamId =
      draft.phase === 'waiver_pick'
        ? (draft.waiverOrder[draft.waiverIndex] ?? null)
        : null;
    draftSnap = {
      round: draft.round,
      totalRounds: draft.totalRounds,
      phase: draft.phase,
      isHazureBid: draft.isHazureBid,
      mode: draft.config.filter.mode,
      noDuplicatePlayer: draft.config.filter.noDuplicatePlayer,
      pendingBidTeamIds: [...draft.pendingBidTeamIds],
      // Strip secret card selections! Guests only learn who has locked in.
      submittedBidTeamIds:
        draft.phase === 'bid_select' ? Object.keys(draft.submittedBids) : [],
      activeWaiverTeamId,
      takenCardIds: draft.takenCardIds,
      usedPlayerKeys: draft.usedPlayerKeys,
      rosters: draft.rosters,
      lastReveal: draft.lastReveal,
      recentLogs: draft.pickLog.slice(-12),
    };
  }

  let seasonSnap: RemoteSeasonSnapshot | undefined;
  if (season) {
    const rostersMap = season.activeForeignDraft
      ? Object.fromEntries(season.teams.map((t) => [t.teamId, t]))
      : undefined;
    seasonSnap = {
      nextDayIndex: season.nextDayIndex,
      totalDays: season.totalDays,
      isComplete: season.isComplete,
      standings: getStandings(season),
      mvp: season.isComplete ? pickSeasonMvp(season) : null,
      recentHighlights: season.recentHighlights.slice(0, 12),
      activeForeignDraft: season.activeForeignDraft,
      rosters: rostersMap,
    };
  }

  return {
    roomCode,
    screen,
    filterSummary: formatFilterSummary(config.filter),
    teams,
    draft: draftSnap,
    season: seasonSnap,
    updatedAt: Date.now(),
  };
}
