import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  CheckCircle2,
  Globe,
  Lock,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import type { SeasonState, TeamRoster } from '../types/game';
import {
  ALL_SLOTS,
  SLOT_LABEL,
  type BatterCard,
  type PitcherCard,
  type PlayerCard,
  type RosterSlotKey,
} from '../types/player';
import {
  MAX_FOREIGN_SIGNS_PER_TEAM,
  MAX_TRADES_PER_TEAM,
  canSwapSlots,
  evaluateCpuTrade,
  getCompatibleSlotsOnTeam,
  getReplaceableSlotsForCard,
  isDeadlineOpen,
} from '../engine/transactionEngine';
import { evaluateTeamDefense } from '../engine/simEngine';
import { PosBadge, RankBadge, TierBadge, formatAvg } from './ui/RankBadge';
import { PlayerCardModal } from './ui/PlayerCardModal';

interface SeasonFrontOfficeProps {
  season: SeasonState;
  onExecuteTrade: (
    teamAId: string,
    slotA: RosterSlotKey,
    teamBId: string,
    slotB: RosterSlotKey,
  ) => { ok: boolean; error?: string };
  onSignForeign: (
    teamId: string,
    foreignCard: PlayerCard,
    replaceSlot: RosterSlotKey,
  ) => { ok: boolean; error?: string };
  onRefreshForeignMarket: () => void;
  onUpdateRoster: (updated: TeamRoster) => void;
}

export function SeasonFrontOffice({
  season,
  onExecuteTrade,
  onSignForeign,
  onRefreshForeignMarket,
  onUpdateRoster,
}: SeasonFrontOfficeProps) {
  const humanTeams = useMemo(
    () => season.teams.filter((t) => t.isHuman),
    [season.teams],
  );
  const [subTab, setSubTab] = useState<'trade' | 'foreign' | 'lineup'>('trade');
  const [myTeamId, setMyTeamId] = useState<string>(
    humanTeams[0]?.teamId ?? season.teams[0]?.teamId ?? '',
  );
  const [targetTeamId, setTargetTeamId] = useState<string>(() => {
    const first = humanTeams[0]?.teamId ?? season.teams[0]?.teamId;
    return season.teams.find((t) => t.teamId !== first)?.teamId ?? '';
  });

  const [selectedMySlot, setSelectedMySlot] = useState<RosterSlotKey | null>(null);
  const [selectedTargetSlot, setSelectedTargetSlot] = useState<RosterSlotKey | null>(null);
  const [selectedForeignCard, setSelectedForeignCard] = useState<PlayerCard | null>(null);
  const [inspectedCard, setInspectedCard] = useState<PlayerCard | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const deadlineOpen = isDeadlineOpen(season);
  const gamesLeftUntilDeadline = Math.max(
    0,
    season.tradeDeadlineDay - season.nextDayIndex,
  );

  const myTeam = season.teams.find((t) => t.teamId === myTeamId);
  const targetTeam = season.teams.find((t) => t.teamId === targetTeamId);

  const myTradesLeft = Math.max(
    0,
    MAX_TRADES_PER_TEAM - (season.tradesUsed[myTeamId] ?? 0),
  );
  const myForeignLeft = Math.max(
    0,
    MAX_FOREIGN_SIGNS_PER_TEAM - (season.foreignSignsUsed[myTeamId] ?? 0),
  );

  const compatibleTargetSlots = useMemo(() => {
    if (!myTeam || !targetTeam || !selectedMySlot) return new Set<RosterSlotKey>();
    return new Set(getCompatibleSlotsOnTeam(myTeam, selectedMySlot, targetTeam));
  }, [myTeam, targetTeam, selectedMySlot]);

  const cpuEval = useMemo(() => {
    if (!myTeam || !targetTeam || !selectedMySlot || !selectedTargetSlot) return null;
    if (targetTeam.isHuman) return null;
    if (!canSwapSlots(myTeam, selectedMySlot, targetTeam, selectedTargetSlot)) return null;
    return evaluateCpuTrade(
      season,
      myTeam.teamId,
      selectedMySlot,
      targetTeam.teamId,
      selectedTargetSlot,
    );
  }, [season, myTeam, targetTeam, selectedMySlot, selectedTargetSlot]);

  const canConfirmTrade =
    deadlineOpen &&
    myTeam &&
    targetTeam &&
    selectedMySlot &&
    selectedTargetSlot &&
    canSwapSlots(myTeam, selectedMySlot, targetTeam, selectedTargetSlot) &&
    myTradesLeft > 0 &&
    (season.tradesUsed[targetTeam.teamId] ?? 0) < MAX_TRADES_PER_TEAM &&
    (targetTeam.isHuman || Boolean(cpuEval?.accepted));

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
    window.setTimeout(() => setFeedback(null), 3500);
  };

  const handleConfirmTrade = () => {
    if (!myTeam || !targetTeam || !selectedMySlot || !selectedTargetSlot) return;
    const res = onExecuteTrade(
      myTeam.teamId,
      selectedMySlot,
      targetTeam.teamId,
      selectedTargetSlot,
    );
    if (res.ok) {
      setSelectedMySlot(null);
      setSelectedTargetSlot(null);
      showToast('ok', 'トレードが成立しました！');
    } else {
      showToast('err', res.error ?? 'トレードを実行できませんでした');
    }
  };

  const handleConfirmForeignSign = (replaceSlot: RosterSlotKey) => {
    if (!myTeam || !selectedForeignCard) return;
    const res = onSignForeign(myTeam.teamId, selectedForeignCard, replaceSlot);
    if (res.ok) {
      showToast(
        'ok',
        `${selectedForeignCard.name}（${selectedForeignCard.year}）を獲得しました！`,
      );
      setSelectedForeignCard(null);
    } else {
      showToast('err', res.error ?? '獲得できませんでした');
    }
  };

  const formatMiniStat = (card: PlayerCard): string => {
    if (card.kind === 'batter') {
      const s = season.batterStats[card.id];
      if (!s || s.pa === 0) return `OPS+ ${card.raw.ops_plus.toFixed(0)}`;
      return `${formatAvg(s.avg)} ${s.hr}HR OPS ${s.ops.toFixed(3)}`;
    }
    const s = season.pitcherStats[card.id];
    if (!s || s.outs === 0) return `FIP- ${card.raw.fip_minus.toFixed(0)}`;
    return `防${s.era.toFixed(2)} ${s.w}勝${s.l}敗${s.sv > 0 ? ` ${s.sv}S` : ''}`;
  };

  if (!myTeam) return null;

  const swapInList = (list: RosterSlotKey[], i: number, j: number) => {
    if (j < 0 || j >= list.length) return list;
    const copy = [...list];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  };

  const dhCard = myTeam.slots.DH as BatterCard | undefined;
  const teamDef = evaluateTeamDefense(myTeam);

  return (
    <div className="space-y-4">
      {/* Deadline & Quotas Banner */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
          deadlineOpen
            ? 'border-amber-500/40 bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900'
            : 'border-slate-700 bg-slate-900/80'
        }`}
      >
        <div className="flex items-center gap-3">
          {deadlineOpen ? (
            <Globe className="h-5 w-5 text-amber-400" />
          ) : (
            <Lock className="h-5 w-5 text-slate-400" />
          )}
          <div>
            <div className="text-sm font-black text-white">
              {deadlineOpen
                ? `補強・トレード期限（Day ${season.tradeDeadlineDay}）まで残り ${gamesLeftUntilDeadline} 試合`
                : `補強・トレード期限（Day ${season.tradeDeadlineDay}）は終了しました`}
            </div>
            <p className="text-[11px] text-slate-400">
              {deadlineOpen
                ? 'NPB支配下登録期限（7/31相当）まで、トレード・助っ人外国人獲得が可能です。オーダー調整はいつでも可能。'
                : 'トレード・助っ人獲得は締め切られましたが、オーダー調整はシーズン終了まで行えます。'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-bold text-sky-200">
            トレード残 {myTradesLeft}/{MAX_TRADES_PER_TEAM}
          </span>
          <span className="rounded-lg border border-fuchsia-500/40 bg-fuchsia-500/15 px-2.5 py-1 font-bold text-fuchsia-200">
            助っ人残 {myForeignLeft}/{MAX_FOREIGN_SIGNS_PER_TEAM}
          </span>
        </div>
      </div>

      {/* Team Switcher & Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {humanTeams.map((t) => (
            <button
              key={t.teamId}
              type="button"
              onClick={() => {
                setMyTeamId(t.teamId);
                setSelectedMySlot(null);
                setSelectedForeignCard(null);
                if (targetTeamId === t.teamId) {
                  const other = season.teams.find((x) => x.teamId !== t.teamId);
                  setTargetTeamId(other?.teamId ?? '');
                  setSelectedTargetSlot(null);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                myTeamId === t.teamId
                  ? 'border-emerald-400 bg-emerald-500/20 text-white'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: t.accentColor }}
              />
              {t.teamName}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setSubTab('trade')}
            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 transition ${
              subTab === 'trade'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            トレード交渉
          </button>
          <button
            type="button"
            onClick={() => setSubTab('foreign')}
            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 transition ${
              subTab === 'foreign'
                ? 'bg-fuchsia-500 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            助っ人スカウト
          </button>
          <button
            type="button"
            onClick={() => setSubTab('lineup')}
            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 transition ${
              subTab === 'lineup'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            オーダー調整
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold ${
            feedback.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/40 text-rose-200'
          }`}
        >
          {feedback.kind === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          ) : (
            <XCircle className="h-4 w-4 text-rose-400" />
          )}
          {feedback.text}
        </div>
      )}

      {/* --- SUBTAB 1: 1-on-1 TRADE --- */}
      {subTab === 'trade' && (
        <div className="space-y-4">
          {/* Trade Proposal Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2">
                <span className="block text-[10px] text-slate-400">放出（{myTeam.teamName}）</span>
                <span className="font-bold text-white">
                  {selectedMySlot && myTeam.slots[selectedMySlot]
                    ? `${SLOT_LABEL[selectedMySlot]} ${myTeam.slots[selectedMySlot]!.name}`
                    : '下の左リストから選択'}
                </span>
              </div>
              <ArrowLeftRight className="h-4 w-4 text-slate-500" />
              <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2">
                <span className="block text-[10px] text-slate-400">
                  獲得（{targetTeam?.teamName ?? '相手'}）
                </span>
                <span className="font-bold text-white">
                  {selectedTargetSlot && targetTeam?.slots[selectedTargetSlot]
                    ? `${SLOT_LABEL[selectedTargetSlot]} ${targetTeam.slots[selectedTargetSlot]!.name}`
                    : '下の右リストから選択'}
                </span>
              </div>

              {cpuEval && (
                <div
                  className={`rounded-xl border px-3 py-2 text-[11px] font-bold ${
                    cpuEval.verdict === 'accept'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : cpuEval.verdict === 'close'
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                        : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                  }`}
                >
                  <div>
                    {cpuEval.verdict === 'accept'
                      ? '✅ CPU承諾見込み'
                      : cpuEval.verdict === 'close'
                        ? '⚖️ あと一歩（拒否）'
                        : '❌ CPU拒否見込み'}
                  </div>
                  <div className="text-[10px] font-normal opacity-90">{cpuEval.reason}</div>
                </div>
              )}

              {targetTeam?.isHuman && selectedMySlot && selectedTargetSlot && (
                <span className="rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-[11px] font-bold text-sky-200">
                  対人トレード（合意して実行）
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={!canConfirmTrade}
              onClick={handleConfirmTrade}
              className="rounded-xl bg-sky-500 px-5 py-2.5 text-xs font-black text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
            >
              トレード成立
            </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* My Team Roster */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3 space-y-2">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-xs font-bold text-emerald-300">
                  自チーム：{myTeam.teamName}
                </h3>
                <span className="text-[10px] text-slate-400">放出する選手をクリック</span>
              </div>
              <div className="grid max-h-[26rem] gap-1.5 overflow-y-auto pr-1">
                {ALL_SLOTS.map((slot) => {
                  const card = myTeam.slots[slot];
                  if (!card) return null;
                  const active = selectedMySlot === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => {
                        setSelectedMySlot(slot);
                        setSelectedTargetSlot(null);
                      }}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                        active
                          ? 'border-emerald-400 bg-emerald-500/20'
                          : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="w-7 shrink-0 text-[10px] font-black text-slate-400">
                          {SLOT_LABEL[slot]}
                        </span>
                        <TierBadge tier={card.tier} />
                        <div className="min-w-0">
                          <div className="truncate font-bold text-white">
                            {card.name}{' '}
                            <span className="text-[10px] font-normal text-slate-400">
                              ({card.year})
                            </span>
                          </div>
                          <div className="text-[10px] tabular-nums text-slate-400">
                            {formatMiniStat(card)}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] font-black tabular-nums text-emerald-300">
                        {card.overallScore.toFixed(0)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Target Team Roster */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <h3 className="text-xs font-bold text-sky-300">相手チーム</h3>
                <select
                  value={targetTeamId}
                  onChange={(e) => {
                    setTargetTeamId(e.target.value);
                    setSelectedTargetSlot(null);
                  }}
                  aria-label="トレード相手チーム"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-bold text-white"
                >
                  {season.teams
                    .filter((t) => t.teamId !== myTeam.teamId)
                    .map((t) => (
                      <option key={t.teamId} value={t.teamId}>
                        {t.teamName} ({t.isHuman ? '対人' : 'CPU'}) 残
                        {MAX_TRADES_PER_TEAM - (season.tradesUsed[t.teamId] ?? 0)}
                      </option>
                    ))}
                </select>
              </div>
              {targetTeam && (
                <div className="grid max-h-[26rem] gap-1.5 overflow-y-auto pr-1">
                  {ALL_SLOTS.map((slot) => {
                    const card = targetTeam.slots[slot];
                    if (!card) return null;
                    const active = selectedTargetSlot === slot;
                    const compatible = !selectedMySlot || compatibleTargetSlots.has(slot);
                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={Boolean(selectedMySlot) && !compatible}
                        onClick={() => setSelectedTargetSlot(slot)}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition disabled:cursor-not-allowed disabled:opacity-25 ${
                          active
                            ? 'border-sky-400 bg-sky-500/20'
                            : compatible && selectedMySlot
                              ? 'border-sky-500/40 bg-slate-950/80 hover:border-sky-400'
                              : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="w-7 shrink-0 text-[10px] font-black text-slate-400">
                            {SLOT_LABEL[slot]}
                          </span>
                          <TierBadge tier={card.tier} />
                          <div className="min-w-0">
                            <div className="truncate font-bold text-white">
                              {card.name}{' '}
                              <span className="text-[10px] font-normal text-slate-400">
                                ({card.year})
                              </span>
                            </div>
                            <div className="text-[10px] tabular-nums text-slate-400">
                              {formatMiniStat(card)}
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] font-black tabular-nums text-sky-300">
                          {card.overallScore.toFixed(0)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* --- SUBTAB 2: FOREIGN FREE AGENT SCOUTING --- */}
      {subTab === 'foreign' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-300">
              実在NPB助っ人外国人選手から途中補強できます（獲得すると対象枠の選手と入替）。
            </p>
            <button
              type="button"
              disabled={!deadlineOpen}
              onClick={() => {
                setSelectedForeignCard(null);
                onRefreshForeignMarket();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/15 px-3.5 py-2 text-xs font-bold text-fuchsia-200 transition hover:bg-fuchsia-500/25 disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              スカウト市場を更新（新候補6名）
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {season.foreignMarket.map((card) => {
              const replaceable = getReplaceableSlotsForCard(myTeam, card);
              const isSelected = selectedForeignCard?.id === card.id;
              return (
                <div
                  key={card.id}
                  className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition ${
                    isSelected
                      ? 'border-fuchsia-400 bg-fuchsia-950/30'
                      : 'border-slate-800 bg-slate-900/85 hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setInspectedCard(card)}
                    className="space-y-2 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <TierBadge tier={card.tier} />
                      <PosBadge
                        pos={card.kind === 'batter' ? card.primaryPos : card.naturalRole}
                      />
                      <span className="text-[11px] tabular-nums text-slate-400">
                        {card.year} {card.team}
                      </span>
                    </div>
                    <div className="text-lg font-black text-white">{card.name}</div>
                    {card.kind === 'batter' ? (
                      <div className="space-y-1.5">
                        <div className="text-xs font-bold tabular-nums text-amber-300">
                          OPS+ {card.raw.ops_plus.toFixed(1)} ・ {formatAvg(card.raw.avg)}{' '}
                          {card.raw.hr}HR
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <RankBadge compact label="ミ" rank={card.raw.meet_rank} value={card.raw.meet} />
                          <RankBadge compact label="パ" rank={card.raw.power_rank} value={card.raw.power} />
                          <RankBadge compact label="守" rank={card.raw.defense_rank} value={card.raw.defense} />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="text-xs font-bold tabular-nums text-sky-300">
                          FIP- {card.raw.fip_minus.toFixed(1)} ・ 防{card.raw.era.toFixed(2)} (
                          {card.raw.ip.toFixed(0)}回)
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <RankBadge compact label="球" rank={card.raw.stuff_rank} value={card.raw.stuff} />
                          <RankBadge compact label="制" rank={card.raw.control_rank} value={card.raw.control} />
                          <RankBadge compact label="ス" rank={card.raw.stamina_rank} value={card.raw.stamina} />
                        </div>
                      </div>
                    )}
                  </button>

                  {isSelected ? (
                    <div className="space-y-1.5 rounded-xl border border-fuchsia-500/40 bg-slate-950/80 p-2.5">
                      <div className="text-[10px] font-bold text-fuchsia-300">
                        入替先の枠を選択（退団する選手）:
                      </div>
                      <div className="space-y-1">
                        {replaceable.map((slot) => {
                          const oldCard = myTeam.slots[slot];
                          return (
                            <button
                              key={slot}
                              type="button"
                              onClick={() => handleConfirmForeignSign(slot)}
                              className="flex w-full items-center justify-between rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] hover:border-fuchsia-400 hover:bg-fuchsia-500/15"
                            >
                              <span className="truncate font-bold text-white">
                                {SLOT_LABEL[slot]}: {oldCard?.name}
                              </span>
                              <span className="shrink-0 font-black text-fuchsia-300">入替 →</span>
                            </button>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedForeignCard(null)}
                        className="w-full pt-1 text-[10px] text-slate-400 hover:text-white"
                      >
                        キャンセル
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!deadlineOpen || myForeignLeft <= 0 || replaceable.length === 0}
                      onClick={() => setSelectedForeignCard(card)}
                      className="w-full rounded-xl bg-fuchsia-500 py-2 text-xs font-black text-white transition hover:bg-fuchsia-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      {replaceable.length === 0 ? '該当枠なし' : '獲得して入替'}
                    </button>
                  )}
                </div>
              );
            })}
            {season.foreignMarket.length === 0 && (
              <div className="col-span-full rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">
                現在のスカウト市場に候補がいません。「スカウト市場を更新」を押してください。
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- SUBTAB 3: IN-SEASON LINEUP ADJUSTMENT --- */}
      {subTab === 'lineup' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-4 py-2.5 text-xs">
            <span className="flex items-center gap-2 font-bold text-emerald-300">
              <Shield className="h-4 w-4" />
              チーム守備力:
              <RankBadge compact rank={teamDef.defenseRank} value={teamDef.overallDefense} />
            </span>
            <span className="tabular-nums text-slate-300">
              BABIP抑止 {teamDef.babipMod > 0 ? `+${teamDef.babipMod.toFixed(3)}` : teamDef.babipMod.toFixed(3)} / 併殺率 {(teamDef.dpRate * 100).toFixed(1)}%
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="space-y-1.5 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
              <h3 className="mb-2 text-xs font-bold text-emerald-300">打順（1〜9番）</h3>
              {myTeam.battingOrder.map((slot, idx) => {
                const c = myTeam.slots[slot] as BatterCard | undefined;
                if (!c) return null;
                return (
                  <div
                    key={slot}
                    className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2 text-xs"
                  >
                    <span className="w-5 font-black tabular-nums text-emerald-300">
                      {idx + 1}
                    </span>
                    <PosBadge pos={slot === 'DH' ? 'DH' : c.primaryPos} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold text-white">{c.name}</div>
                      <div className="text-[10px] tabular-nums text-slate-400">
                        {formatMiniStat(c)}
                      </div>
                    </div>
                    {slot !== 'DH' && dhCard && dhCard.primaryPos === c.primaryPos && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateRoster({
                            ...myTeam,
                            slots: { ...myTeam.slots, [slot]: dhCard, DH: c },
                            battingOrder: myTeam.battingOrder.map((s) =>
                              s === slot ? 'DH' : s === 'DH' ? slot : s,
                            ),
                          })
                        }
                        className="rounded border border-violet-500/40 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-bold text-violet-300"
                      >
                        DH入替
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() =>
                        onUpdateRoster({
                          ...myTeam,
                          battingOrder: swapInList(myTeam.battingOrder, idx, idx - 1),
                        })
                      }
                      className="p-0.5 text-slate-400 hover:text-white disabled:opacity-25"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === myTeam.battingOrder.length - 1}
                      onClick={() =>
                        onUpdateRoster({
                          ...myTeam,
                          battingOrder: swapInList(myTeam.battingOrder, idx, idx + 1),
                        })
                      }
                      className="p-0.5 text-slate-400 hover:text-white disabled:opacity-25"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </section>

            <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="space-y-1.5">
                <h3 className="text-xs font-bold text-rose-300">先発ローテーション</h3>
                {myTeam.rotationOrder.map((slot, idx) => {
                  const p = myTeam.slots[slot] as PitcherCard | undefined;
                  if (!p) return null;
                  return (
                    <div
                      key={slot}
                      className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-1.5 text-xs"
                    >
                      <span className="w-8 text-[10px] font-black text-rose-300">
                        先{idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-bold text-white">{p.name}</div>
                        <div className="text-[10px] tabular-nums text-slate-400">
                          {formatMiniStat(p)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() =>
                          onUpdateRoster({
                            ...myTeam,
                            rotationOrder: swapInList(myTeam.rotationOrder, idx, idx - 1),
                          })
                        }
                        className="p-0.5 text-slate-400 hover:text-white disabled:opacity-25"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === myTeam.rotationOrder.length - 1}
                        onClick={() =>
                          onUpdateRoster({
                            ...myTeam,
                            rotationOrder: swapInList(myTeam.rotationOrder, idx, idx + 1),
                          })
                        }
                        className="p-0.5 text-slate-400 hover:text-white disabled:opacity-25"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xs font-bold text-cyan-300">中継ぎ・守護神</h3>
                {myTeam.bullpenOrder.map((slot, idx) => {
                  const p = myTeam.slots[slot] as PitcherCard | undefined;
                  if (!p) return null;
                  return (
                    <div
                      key={slot}
                      className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-1.5 text-xs"
                    >
                      <span className="w-10 text-[10px] font-black text-cyan-300">
                        {idx < 2 ? '勝ちP' : 'ビハ'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-bold text-white">{p.name}</div>
                        <div className="text-[10px] tabular-nums text-slate-400">
                          {formatMiniStat(p)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const oldCloser = myTeam.closerSlot;
                          const nextBullpen = [...myTeam.bullpenOrder];
                          nextBullpen[idx] = oldCloser;
                          onUpdateRoster({
                            ...myTeam,
                            closerSlot: slot,
                            bullpenOrder: nextBullpen,
                          });
                        }}
                        className="rounded border border-fuchsia-500/40 bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-bold text-fuchsia-300"
                      >
                        抑えへ
                      </button>
                    </div>
                  );
                })}
                {(() => {
                  const cl = myTeam.slots[myTeam.closerSlot] as PitcherCard | undefined;
                  return cl ? (
                    <div className="flex items-center justify-between rounded-xl border border-fuchsia-500/40 bg-fuchsia-950/30 px-3 py-2 text-xs">
                      <span className="font-bold text-white">
                        <span className="mr-2 text-fuchsia-300">守護神</span>
                        {cl.name}
                      </span>
                      <span className="text-[10px] tabular-nums text-fuchsia-200">
                        {formatMiniStat(cl)}
                      </span>
                    </div>
                  ) : null;
                })()}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Transaction Log */}
      {season.transactions.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-2">
          <h3 className="text-xs font-bold text-slate-300">今季のトレード・補強履歴</h3>
          <div className="space-y-1.5 text-xs">
            {season.transactions.map((tx) => (
              <div
                key={tx.id}
                className="flex items-center gap-2 rounded-lg bg-slate-950/70 px-3 py-1.5"
              >
                <span className="font-mono text-[10px] font-bold text-amber-400">
                  D{tx.day}
                </span>
                <span className="text-slate-200">{tx.summary}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <PlayerCardModal
        card={inspectedCard}
        onClose={() => setInspectedCard(null)}
      />
    </div>
  );
}
