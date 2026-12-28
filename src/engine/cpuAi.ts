import {
  ALL_SLOTS,
  BATTER_SLOTS,
  RP_SLOTS,
  SP_SLOTS,
  type BatterCard,
  type FieldPos,
  type PitcherCard,
  type PlayerCard,
  type RosterSlotKey,
} from '../types/player';
import type { TeamRoster } from '../types/game';

const FIELD_POS_TO_SLOTS: Record<FieldPos, RosterSlotKey[]> = {
  捕: ['C'],
  一: ['1B'],
  二: ['2B'],
  三: ['3B'],
  遊: ['SS'],
  外: ['OF1', 'OF2', 'OF3'],
};

export function findOpenSlotForCard(
  roster: TeamRoster,
  card: PlayerCard,
): RosterSlotKey | null {
  if (card.kind === 'batter') {
    if (card.primaryPos !== '指') {
      const directSlots = FIELD_POS_TO_SLOTS[card.primaryPos];
      for (const s of directSlots) {
        if (!roster.slots[s]) return s;
      }
    }
    // Overflow to DH if open
    if (!roster.slots.DH) return 'DH';
    return null;
  }

  if (card.naturalRole === 'SP') {
    for (const s of SP_SLOTS) {
      if (!roster.slots[s]) return s;
    }
    return null;
  }

  if (card.naturalRole === 'CL') {
    if (!roster.slots.CL) return 'CL';
    for (const s of RP_SLOTS) {
      if (!roster.slots[s]) return s;
    }
    return null;
  }

  // RP natural role: prefer RP1..RP4, can also fill CL
  for (const s of RP_SLOTS) {
    if (!roster.slots[s]) return s;
  }
  if (!roster.slots.CL) return 'CL';
  return null;
}

export function getRosterSlotCounts(roster: TeamRoster) {
  const filled = (slot: RosterSlotKey) => Boolean(roster.slots[slot]);
  return {
    C: filled('C') ? 1 : 0,
    '1B': filled('1B') ? 1 : 0,
    '2B': filled('2B') ? 1 : 0,
    '3B': filled('3B') ? 1 : 0,
    SS: filled('SS') ? 1 : 0,
    OF: (filled('OF1') ? 1 : 0) + (filled('OF2') ? 1 : 0) + (filled('OF3') ? 1 : 0),
    DH: filled('DH') ? 1 : 0,
    SP: SP_SLOTS.filter(filled).length,
    RP: RP_SLOTS.filter(filled).length,
    CL: filled('CL') ? 1 : 0,
    total: ALL_SLOTS.filter(filled).length,
    batters: BATTER_SLOTS.filter(filled).length,
    pitchers:
      SP_SLOTS.filter(filled).length +
      RP_SLOTS.filter(filled).length +
      (filled('CL') ? 1 : 0),
  };
}

export function autoBuildLineup(roster: TeamRoster): TeamRoster {
  const batters: { slot: RosterSlotKey; card: BatterCard }[] = [];
  for (const s of BATTER_SLOTS) {
    const c = roster.slots[s];
    if (c && c.kind === 'batter') {
      batters.push({ slot: s, card: c });
    }
  }

  // Optimize batting order:
  // 1st: best OBP + speed, 2nd: high OBP + contact/OPS+, 3rd-4th-5th: highest OPS+/power
  let battingOrder: RosterSlotKey[] = batters.map((b) => b.slot);
  if (batters.length === 9) {
    const remaining = [...batters];
    const popBest = (scoreFn: (b: { slot: RosterSlotKey; card: BatterCard }) => number) => {
      remaining.sort((a, b) => scoreFn(b) - scoreFn(a));
      return remaining.shift()!;
    };
    const cleanup = popBest((b) => b.card.simProfile.adjOpsPlus * 0.7 + b.card.raw.power * 0.8);
    const third = popBest((b) => b.card.simProfile.adjOpsPlus + b.card.raw.meet * 0.3);
    const first = popBest(
      (b) => b.card.simProfile.adjObpPlus * 1.1 + b.card.raw.speed * 0.75,
    );
    const second = popBest(
      (b) => b.card.simProfile.adjObpPlus * 0.8 + b.card.simProfile.adjOpsPlus * 0.5,
    );
    const fifth = popBest((b) => b.card.simProfile.adjOpsPlus * 0.8 + b.card.raw.power * 0.5);
    const rest = remaining.sort(
      (a, b) => b.card.simProfile.adjOpsPlus - a.card.simProfile.adjOpsPlus,
    );
    battingOrder = [
      first.slot,
      second.slot,
      third.slot,
      cleanup.slot,
      fifth.slot,
      ...rest.map((r) => r.slot),
    ];
  }

  // Sort SP1..6 by overall score descending
  const spEntries = SP_SLOTS.map((slot) => ({
    slot,
    card: roster.slots[slot] as PitcherCard | undefined,
  }))
    .filter((e): e is { slot: RosterSlotKey; card: PitcherCard } => Boolean(e.card))
    .sort((a, b) => b.card.overallScore - a.card.overallScore);

  const relievers = [...RP_SLOTS, 'CL' as RosterSlotKey]
    .map((slot) => ({
      slot,
      card: roster.slots[slot] as PitcherCard | undefined,
    }))
    .filter((e): e is { slot: RosterSlotKey; card: PitcherCard } => Boolean(e.card));

  // Prefer natural CL for closer slot, tie-break by FIP-/overall
  const sortedForCloser = [...relievers].sort((a, b) => {
    const aBonus = a.card.naturalRole === 'CL' ? 18 : 0;
    const bBonus = b.card.naturalRole === 'CL' ? 18 : 0;
    return b.card.overallScore + bBonus - (a.card.overallScore + aBonus);
  });

  const closerEntry = sortedForCloser[0];
  const bullpenEntries = relievers
    .filter((r) => r.slot !== closerEntry?.slot)
    .sort((a, b) => b.card.overallScore - a.card.overallScore);

  return {
    ...roster,
    battingOrder,
    rotationOrder: spEntries.map((e) => e.slot),
    bullpenOrder: bullpenEntries.map((e) => e.slot),
    closerSlot: closerEntry?.slot ?? 'CL',
  };
}

export function chooseCpuPick(
  roster: TeamRoster,
  legalCandidates: PlayerCard[],
  rng: () => number = Math.random,
): PlayerCard | null {
  if (legalCandidates.length === 0) return null;

  const counts = getRosterSlotCounts(roster);
  const scored = legalCandidates.map((card) => {
    let score = card.overallScore;

    // Personality bias
    if (roster.personality === 'offense' && card.kind === 'batter') {
      score += 10;
    } else if (roster.personality === 'pitching' && card.kind === 'pitcher') {
      score += 10;
    }

    // Scarcity boost for catcher, shortstop, and natural closer
    if (card.kind === 'batter') {
      if (card.primaryPos === '捕' && counts.C === 0) score += 12;
      if (card.primaryPos === '遊' && counts.SS === 0) score += 7;
      if (card.primaryPos === '二' && counts['2B'] === 0) score += 4;
      // Avoid burning DH slot on weak player early
      if (findOpenSlotForCard(roster, card) === 'DH' && counts.total < 12) {
        score -= 8;
      }
    } else {
      if (card.naturalRole === 'CL' && counts.CL === 0) score += 9;
      if (card.naturalRole === 'SP' && counts.SP < 3) score += 6;
    }

    // Slight randomness so CPU drafts feel lively and varied
    score += rng() * 11;
    return { card, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.card ?? null;
}
