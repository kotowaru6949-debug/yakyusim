import { describe, expect, it } from 'vitest';
import {
  buildRoomSnapshot,
  generateRoomCode,
  normalizeRoomCode,
  roomCodeToPeerId,
} from '../protocol';
import { buildSyntheticDataset } from '../../engine/__tests__/poolGenerator.test';
import { createDraftState, submitSecretBid } from '../../engine/draftEngine';
import { createSeededRng } from '../../engine/poolGenerator';
import type { GameConfig } from '../../types/game';

function makeConfig(): GameConfig {
  return {
    humanCount: 2,
    leagueSize: 4,
    enableCompetitiveBids: true,
    competitiveRounds: 5,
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
}

describe('remote protocol', () => {
  it('generates unambiguous 6-char room codes and peer IDs', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode();
      expect(code).toMatch(/^[A-HJ-KM-NP-Z2-9]{6}$/);
      expect(roomCodeToPeerId(code)).toBe(`yakyusim-${code}`);
    }
    expect(normalizeRoomCode('ab-3k 7p!')).toBe('AB3K7P');
  });

  it('never leaks secret bid cardIds in snapshot during bid_select and supports out-of-order bids', () => {
    const ds = buildSyntheticDataset();
    const cfg = makeConfig();
    const rng = createSeededRng(101);
    let draft = createDraftState(ds.allCards, cfg, 7);

    // P2 (phone guest) submits FIRST before P1 (host)!
    const p2Card = draft.sharedPool[1];
    draft = submitSecretBid(draft, 't2', p2Card.id, rng);
    expect(draft.phase).toBe('bid_select');

    const snap = buildRoomSnapshot({
      roomCode: 'AB3K7P',
      screen: 'draft',
      config: cfg,
      connectedTeamMap: { t2: { peerId: 'guest-peer', guestName: 'スマホP2' } },
      draft,
      season: null,
    });

    expect(snap.draft?.submittedBidTeamIds).toEqual(['t2']);
    // Ensure the secret card ID is NOT present anywhere in the serialized snapshot
    const serialized = JSON.stringify(snap);
    expect(serialized).not.toContain(p2Card.id);
    expect(snap.teams.find((t) => t.teamId === 't2')?.connected).toBe(true);

    // Now P1 submits -> resolves cleanly into bid_reveal!
    const p1Card = draft.sharedPool[0];
    draft = submitSecretBid(draft, 't1', p1Card.id, rng);
    expect(draft.phase).toBe('bid_reveal');
    expect(draft.lastReveal).not.toBeNull();
  });
});
