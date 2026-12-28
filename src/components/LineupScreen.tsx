import { useState } from 'react';
import { ArrowDown, ArrowLeftRight, ArrowUp, Play, Shield, Sparkles, Wand2 } from 'lucide-react';
import type { TeamRoster } from '../types/game';
import { SLOT_LABEL, type BatterCard, type PitcherCard, type RosterSlotKey } from '../types/player';
import { autoBuildLineup } from '../engine/cpuAi';
import { evaluateTeamDefense } from '../engine/simEngine';
import { PosBadge, RankBadge, formatAvg } from './ui/RankBadge';

interface LineupScreenProps {
  rosters: Record<string, TeamRoster>;
  teamIds: string[];
  onUpdateRoster: (roster: TeamRoster) => void;
  onStartSeason: () => void;
  onBackToDraft: () => void;
}

export function LineupScreen({
  rosters,
  teamIds,
  onUpdateRoster,
  onStartSeason,
  onBackToDraft,
}: LineupScreenProps) {
  const humanIds = teamIds.filter((id) => rosters[id]?.isHuman);
  const [selectedTeamId, setSelectedTeamId] = useState<string>(
    humanIds[0] ?? teamIds[0] ?? '',
  );

  const roster = rosters[selectedTeamId];
  if (!roster) return null;

  const swapInList = (
    list: RosterSlotKey[],
    i: number,
    j: number,
  ): RosterSlotKey[] => {
    if (j < 0 || j >= list.length) return list;
    const copy = [...list];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  };

  const moveBatter = (idx: number, dir: -1 | 1) => {
    onUpdateRoster({
      ...roster,
      battingOrder: swapInList(roster.battingOrder, idx, idx + dir),
    });
  };

  const moveStarter = (idx: number, dir: -1 | 1) => {
    onUpdateRoster({
      ...roster,
      rotationOrder: swapInList(roster.rotationOrder, idx, idx + dir),
    });
  };

  const moveReliever = (idx: number, dir: -1 | 1) => {
    onUpdateRoster({
      ...roster,
      bullpenOrder: swapInList(roster.bullpenOrder, idx, idx + dir),
    });
  };

  const promoteToCloser = (bullpenIdx: number) => {
    const newCloser = roster.bullpenOrder[bullpenIdx];
    const oldCloser = roster.closerSlot;
    const nextBullpen = [...roster.bullpenOrder];
    nextBullpen[bullpenIdx] = oldCloser;
    onUpdateRoster({
      ...roster,
      closerSlot: newCloser,
      bullpenOrder: nextBullpen,
    });
  };

  const dhCard = roster.slots.DH as BatterCard | undefined;
  const swapWithDh = (fieldSlot: RosterSlotKey) => {
    const fieldCard = roster.slots[fieldSlot];
    if (!fieldCard || !dhCard || fieldSlot === 'DH') return;
    onUpdateRoster({
      ...roster,
      slots: {
        ...roster.slots,
        [fieldSlot]: dhCard,
        DH: fieldCard,
      },
      battingOrder: roster.battingOrder.map((s) =>
        s === fieldSlot ? 'DH' : s === 'DH' ? fieldSlot : s,
      ),
    });
  };

  const teamDef = evaluateTeamDefense(roster);

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold tracking-widest text-sky-400">
            <Sparkles className="h-3.5 w-3.5" />
            PRE-SEASON LINEUP
          </div>
          <h1 className="text-2xl font-black text-white">開幕前オーダー編成</h1>
          <p className="text-xs text-slate-400">
            打順（1〜9番）・先発ローテ（1〜6番手）・中継ぎ・抑えを設定してペナント開幕へ進みましょう。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onUpdateRoster(autoBuildLineup(roster))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-2 text-xs font-bold text-amber-300 transition hover:bg-amber-500/25"
          >
            <Wand2 className="h-4 w-4" />
            おすすめ自動編成
          </button>
          <button
            type="button"
            onClick={onStartSeason}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 py-2.5 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:from-emerald-400 hover:to-teal-300"
          >
            <Play className="h-4 w-4 fill-current" />
            143試合ペナント開幕！
          </button>
        </div>
      </header>

      {/* Team Switcher Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {teamIds.map((tid) => {
          const r = rosters[tid];
          if (!r) return null;
          const active = tid === selectedTeamId;
          return (
            <button
              key={tid}
              type="button"
              onClick={() => setSelectedTeamId(tid)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                active
                  ? 'border-emerald-400 bg-emerald-500/20 text-white'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white'
              }`}
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: r.accentColor }}
              />
              {r.teamName}
              {!r.isHuman && (
                <span className="rounded bg-slate-700 px-1 text-[9px] text-slate-300">CPU</span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onBackToDraft}
          className="ml-auto text-xs text-slate-400 hover:text-white"
        >
          ← ドラフト結果を見る
        </button>
      </div>

      {/* Team Defense Summary Banner */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/30 bg-gradient-to-r from-emerald-950/40 via-slate-900 to-sky-950/30 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold tracking-wider text-emerald-300">
              チーム守備力サマリー（ポジション重み付き）
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <RankBadge rank={teamDef.defenseRank} value={teamDef.overallDefense} />
              <span className="text-xs text-slate-400">
                守備 {teamDef.weightedDef.toFixed(1)} / 捕球 {teamDef.weightedField.toFixed(1)}
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-3 text-xs tabular-nums">
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
            <span className="block text-[10px] text-slate-400">BABIP抑止</span>
            <span className={`font-black ${teamDef.babipMod <= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
              {teamDef.babipMod > 0 ? `+${teamDef.babipMod.toFixed(3)}` : teamDef.babipMod.toFixed(3)}
            </span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
            <span className="block text-[10px] text-slate-400">併殺率</span>
            <span className="font-black text-sky-300">{(teamDef.dpRate * 100).toFixed(1)}%</span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
            <span className="block text-[10px] text-slate-400">捕手盗塁阻止</span>
            <span className={`font-black ${teamDef.catcherSbMod <= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
              {teamDef.catcherSbMod <= 0
                ? `+${Math.round(-teamDef.catcherSbMod * 100)}%`
                : `-${Math.round(teamDef.catcherSbMod * 100)}%`}
            </span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
            <span className="block text-[10px] text-slate-400">推定失策率</span>
            <span className="font-black text-amber-300">{(teamDef.errorRate * 100).toFixed(2)}%</span>
          </div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Batting Order */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 lg:col-span-6">
          <h2 className="mb-3 text-sm font-bold text-emerald-300">
            打順（1〜9番 / 上位ほど打席増）
          </h2>
          <div className="space-y-2">
            {roster.battingOrder.map((slot, idx) => {
              const card = roster.slots[slot] as BatterCard | undefined;
              if (!card) return null;
              return (
                <div
                  key={slot}
                  className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-xs font-black tabular-nums text-emerald-300">
                    {idx + 1}
                  </span>
                  <span className="w-8 shrink-0 text-center">
                    <PosBadge pos={slot === 'DH' ? 'DH' : card.primaryPos} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-white">
                      {card.name}
                      <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                        {card.year} {card.team}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] tabular-nums text-slate-400">
                      <span className="font-bold text-amber-300">
                        OPS+ {card.raw.ops_plus.toFixed(1)}
                      </span>
                      <span>{formatAvg(card.raw.avg)} / {card.raw.hr}HR</span>
                      <RankBadge compact label="走" rank={card.raw.speed_rank} value={card.raw.speed} />
                      <RankBadge compact label="守" rank={card.raw.defense_rank} value={card.raw.defense} />
                      <RankBadge compact label="捕" rank={card.raw.fielding_rank} value={card.raw.fielding} />
                    </div>
                  </div>
                  {slot !== 'DH' && dhCard && dhCard.primaryPos === card.primaryPos && (
                    <button
                      type="button"
                      onClick={() => swapWithDh(slot)}
                      title="同じポジションのDHと守備を入れ替え"
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-violet-500/40 bg-violet-500/15 px-2 py-1 text-[10px] font-bold text-violet-300 transition hover:bg-violet-500/25"
                    >
                      <ArrowLeftRight className="h-3 w-3" />
                      DH入替
                    </button>
                  )}
                  <div className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveBatter(idx, -1)}
                      aria-label="上へ移動"
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === roster.battingOrder.length - 1}
                      onClick={() => moveBatter(idx, 1)}
                      aria-label="下へ移動"
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Pitching Staff */}
        <section className="space-y-4 lg:col-span-6">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <h2 className="mb-3 text-sm font-bold text-rose-300">
              先発ローテーション（6試合に1回登板）
            </h2>
            <div className="space-y-2">
              {roster.rotationOrder.map((slot, idx) => {
                const card = roster.slots[slot] as PitcherCard | undefined;
                if (!card) return null;
                return (
                  <div
                    key={slot}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2"
                  >
                    <span className="flex h-6 w-10 shrink-0 items-center justify-center rounded-md bg-rose-500/20 text-[11px] font-black text-rose-300">
                      先発{idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-white">
                        {card.name}
                        <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                          {card.year} {card.team}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] tabular-nums text-slate-400">
                        <span className="font-bold text-sky-300">
                          FIP- {card.raw.fip_minus.toFixed(1)}
                        </span>
                        <span>目安 {(card.simProfile.targetOuts / 3).toFixed(1)}回</span>
                        <RankBadge compact label="ス" rank={card.raw.stamina_rank} value={card.raw.stamina} />
                      </div>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveStarter(idx, -1)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === roster.rotationOrder.length - 1}
                        onClick={() => moveStarter(idx, 1)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <h2 className="mb-3 text-sm font-bold text-cyan-300">
              中継ぎ・抑え（7〜8回 / 9回セーブ場面）
            </h2>
            <div className="space-y-2">
              {roster.bullpenOrder.map((slot, idx) => {
                const card = roster.slots[slot] as PitcherCard | undefined;
                if (!card) return null;
                return (
                  <div
                    key={slot}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2"
                  >
                    <span className="flex h-6 w-12 shrink-0 items-center justify-center rounded-md bg-cyan-500/20 text-[10px] font-black text-cyan-300">
                      {idx < 2 ? '勝ちP' : 'ビハ'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-white">
                        {card.name}
                        <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                          {card.year} {card.team} ({SLOT_LABEL[slot]})
                        </span>
                      </div>
                      <div className="text-[10px] tabular-nums text-slate-400">
                        <span className="font-bold text-sky-300">
                          FIP- {card.raw.fip_minus.toFixed(1)}
                        </span>{' '}
                        / K-BB%+ {card.derivedKbbPctPlus.toFixed(1)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => promoteToCloser(idx)}
                      className="rounded-md border border-fuchsia-500/40 bg-fuchsia-500/15 px-2 py-1 text-[10px] font-bold text-fuchsia-300 hover:bg-fuchsia-500/25"
                    >
                      抑えへ
                    </button>
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveReliever(idx, -1)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === roster.bullpenOrder.length - 1}
                        onClick={() => moveReliever(idx, 1)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Closer */}
              {(() => {
                const closer = roster.slots[roster.closerSlot] as PitcherCard | undefined;
                if (!closer) return null;
                return (
                  <div className="flex items-center gap-2.5 rounded-xl border border-fuchsia-500/50 bg-fuchsia-950/30 px-3 py-2.5">
                    <span className="flex h-6 w-12 shrink-0 items-center justify-center rounded-md bg-fuchsia-500/30 text-[10px] font-black text-fuchsia-200">
                      守護神
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-black text-white">
                        {closer.name}
                        <span className="ml-1.5 text-[10px] font-normal text-fuchsia-200/80">
                          {closer.year} {closer.team}
                        </span>
                      </div>
                      <div className="text-[10px] tabular-nums text-fuchsia-200/80">
                        FIP- {closer.raw.fip_minus.toFixed(1)} / K-BB%+{' '}
                        {closer.derivedKbbPctPlus.toFixed(1)}
                        {closer.naturalRole === 'CL' && (
                          <span className="ml-1.5 rounded bg-fuchsia-400/20 px-1 text-fuchsia-200">
                            抑え適性ボーナス+
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
