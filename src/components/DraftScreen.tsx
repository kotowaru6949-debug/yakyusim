import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Eye,
  EyeOff,
  FastForward,
  RefreshCw,
  Search,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { DraftState } from '../types/game';
import type { PlayerCard, RosterSlotKey } from '../types/player';
import { ALL_SLOTS, SLOT_LABEL } from '../types/player';
import { canDraftCard, getActiveTeamId, getPoolForTeam } from '../engine/draftEngine';
import { getRosterSlotCounts } from '../engine/cpuAi';
import { normalizeName } from '../data/loader';
import { PosBadge, RankBadge, TierBadge, formatAvg } from './ui/RankBadge';
import { PlayerCardModal } from './ui/PlayerCardModal';

type PosFilter = 'ALL' | 'BAT' | 'PIT' | '捕' | '一' | '二' | '三' | '遊' | '外' | 'SP' | 'RP' | 'CL';
type SortKey = 'overall' | 'ops_plus' | 'defense' | 'fip_minus' | 'k_bb_pct_plus' | 'year';

interface DraftScreenProps {
  draft: DraftState;
  remoteConnectedTeamIds?: Set<string>;
  hostOverrideTeamIds?: Set<string>;
  onToggleHostOverride?: (teamId: string) => void;
  onSubmitBid: (teamId: string, cardId: string) => void;
  onContinueReveal: () => void;
  onSubmitWaiver: (cardId: string) => void;
  onRunCpuStep: () => void;
  onAutoComplete: () => void;
  onRerollPool: () => void;
  onProceedToLineup: () => void;
  onBackToSetup: () => void;
}

export function DraftScreen({
  draft,
  remoteConnectedTeamIds,
  hostOverrideTeamIds,
  onToggleHostOverride,
  onSubmitBid,
  onContinueReveal,
  onSubmitWaiver,
  onRunCpuStep,
  onAutoComplete,
  onRerollPool,
  onProceedToLineup,
  onBackToSetup,
}: DraftScreenProps) {
  const [posFilter, setPosFilter] = useState<PosFilter>('ALL');
  const [onlyNeeded, setOnlyNeeded] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('overall');
  const [sortAsc, setSortAsc] = useState(false);
  const [inspectedCard, setInspectedCard] = useState<PlayerCard | null>(null);
  const [privacyUnlockedFor, setPrivacyUnlockedFor] = useState<string | null>(null);
  const [sideTab, setSideTab] = useState<'roster' | 'log'>('roster');

  const isTeamRemote = (teamId: string | null) =>
    Boolean(
      teamId &&
        remoteConnectedTeamIds?.has(teamId) &&
        !hostOverrideTeamIds?.has(teamId),
    );

  // In bid_select, pick the first local (non-phone) pending human team so Host PC never waits behind a phone
  const localPendingHumans =
    draft.phase === 'bid_select'
      ? draft.pendingBidTeamIds.filter(
          (id) =>
            draft.rosters[id]?.isHuman &&
            !draft.submittedBids[id] &&
            !isTeamRemote(id),
        )
      : [];

  const activeTeamId =
    draft.phase === 'bid_select'
      ? (localPendingHumans[0] ?? getActiveTeamId(draft))
      : (getActiveTeamId(draft) ??
        (draft.phase === 'complete' ? (draft.config.teams[0]?.id ?? null) : null));
  const activeRoster = activeTeamId ? draft.rosters[activeTeamId] : null;
  const activeIsHuman = activeRoster?.isHuman ?? false;
  const waitingForRemoteBid =
    draft.phase === 'bid_select' &&
    localPendingHumans.length === 0 &&
    Boolean(activeTeamId) &&
    isTeamRemote(activeTeamId);
  const waitingForRemoteWaiver =
    draft.phase === 'waiver_pick' &&
    Boolean(activeTeamId) &&
    activeIsHuman &&
    isTeamRemote(activeTeamId);

  // Only show hotseat privacy cover when 2+ LOCAL (non-phone) human teams are still pending in the same round
  const needsPrivacyCover =
    draft.phase === 'bid_select' &&
    localPendingHumans.length > 1 &&
    Boolean(activeTeamId) &&
    activeIsHuman &&
    !waitingForRemoteBid;

  const turnKey = `${draft.round}_${draft.isHazureBid ? 'h' : 'm'}_${activeTeamId ?? ''}`;
  const isPrivacyLocked = needsPrivacyCover && privacyUnlockedFor !== turnKey;

  // Auto-advance CPU turns smoothly during waiver phase
  useEffect(() => {
    if (draft.phase === 'waiver_pick' && activeTeamId && !activeIsHuman) {
      const timer = window.setTimeout(() => {
        onRunCpuStep();
      }, 140);
      return () => window.clearTimeout(timer);
    }
  }, [draft.phase, draft.waiverIndex, draft.round, activeTeamId, activeIsHuman, onRunCpuStep]);

  const pool = useMemo(() => {
    if (!activeTeamId) return draft.sharedPool;
    return getPoolForTeam(draft, activeTeamId);
  }, [draft, activeTeamId]);

  const slotCounts = activeRoster ? getRosterSlotCounts(activeRoster) : null;

  const filteredCandidates = useMemo(() => {
    const q = normalizeName(searchText);
    const list = pool.filter((card) => {
      if (draft.takenCardIds[card.id]) return false;
      if (activeTeamId && onlyNeeded && !canDraftCard(draft, activeTeamId, card)) {
        return false;
      }
      if (q && !card.normalizedName.includes(q) && !card.team.toLowerCase().includes(q)) {
        return false;
      }
      if (posFilter === 'BAT' && card.kind !== 'batter') return false;
      if (posFilter === 'PIT' && card.kind !== 'pitcher') return false;
      if (['捕', '一', '二', '三', '遊', '外'].includes(posFilter)) {
        if (card.kind !== 'batter' || card.primaryPos !== posFilter) return false;
      }
      if (posFilter === 'SP' && (card.kind !== 'pitcher' || card.naturalRole !== 'SP')) {
        return false;
      }
      if (posFilter === 'RP' && (card.kind !== 'pitcher' || card.naturalRole === 'SP')) {
        return false;
      }
      if (posFilter === 'CL' && (card.kind !== 'pitcher' || card.naturalRole !== 'CL')) {
        return false;
      }
      return true;
    });

    const factor = sortAsc ? 1 : -1;
    list.sort((a, b) => {
      if (sortKey === 'year') return factor * (a.year - b.year);
      if (sortKey === 'ops_plus') {
        const av = a.kind === 'batter' ? a.raw.ops_plus : -999;
        const bv = b.kind === 'batter' ? b.raw.ops_plus : -999;
        return factor * (av - bv);
      }
      if (sortKey === 'defense') {
        const av = a.kind === 'batter' ? a.raw.defense * 0.7 + a.raw.fielding * 0.3 : -999;
        const bv = b.kind === 'batter' ? b.raw.defense * 0.7 + b.raw.fielding * 0.3 : -999;
        return factor * (av - bv);
      }
      if (sortKey === 'fip_minus') {
        const av = a.kind === 'pitcher' ? a.raw.fip_minus : 999;
        const bv = b.kind === 'pitcher' ? b.raw.fip_minus : 999;
        return factor * (av - bv);
      }
      if (sortKey === 'k_bb_pct_plus') {
        const av = a.kind === 'pitcher' ? a.derivedKbbPctPlus : -999;
        const bv = b.kind === 'pitcher' ? b.derivedKbbPctPlus : -999;
        return factor * (av - bv);
      }
      return factor * (a.overallScore - b.overallScore);
    });
    return list;
  }, [pool, draft, activeTeamId, onlyNeeded, searchText, posFilter, sortKey, sortAsc]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === 'fip_minus'); // FIP- lower is better
    }
  };

  const handlePickCard = (card: PlayerCard) => {
    if (!activeTeamId || !activeIsHuman) return;
    if (draft.phase === 'bid_select') {
      onSubmitBid(activeTeamId, card.id);
    } else if (draft.phase === 'waiver_pick') {
      onSubmitWaiver(card.id);
    }
  };

  const canReroll =
    draft.pickLog.length === 0 && draft.rerollsUsed < draft.config.rerollLimit;

  const badgeFilterItems: { label: string; have: number; need: number; filter: PosFilter }[] = slotCounts
    ? [
        { label: '捕', have: slotCounts.C, need: 1, filter: '捕' },
        { label: '一', have: slotCounts['1B'], need: 1, filter: '一' },
        { label: '二', have: slotCounts['2B'], need: 1, filter: '二' },
        { label: '三', have: slotCounts['3B'], need: 1, filter: '三' },
        { label: '遊', have: slotCounts.SS, need: 1, filter: '遊' },
        { label: '外', have: slotCounts.OF, need: 3, filter: '外' },
        { label: 'DH', have: slotCounts.DH, need: 1, filter: 'BAT' },
        { label: '先', have: slotCounts.SP, need: 6, filter: 'SP' },
        { label: '中', have: slotCounts.RP, need: 4, filter: 'RP' },
        { label: '抑', have: slotCounts.CL, need: 1, filter: 'CL' },
      ]
    : [];

  return (
    <div className="mx-auto max-w-[92rem] space-y-4 px-3 py-4 sm:px-5">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 backdrop-blur">
        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-xl bg-slate-950 px-3 py-1.5 text-center border border-slate-800">
            <div className="text-[10px] font-bold text-slate-400">ROUND</div>
            <div className="text-xl font-black tabular-nums text-emerald-400">
              {draft.round}
              <span className="text-xs font-semibold text-slate-500">/{draft.totalRounds}</span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                  draft.phase === 'bid_select'
                    ? draft.isHazureBid
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : draft.phase === 'bid_reveal'
                      ? 'bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/40'
                      : draft.phase === 'complete'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                }`}
              >
                {draft.phase === 'bid_select'
                  ? draft.isHazureBid
                    ? '外れ再入札（秘密）'
                    : '競合入札（秘密）'
                  : draft.phase === 'bid_reveal'
                    ? '一斉オープン＆抽選結果'
                    : draft.phase === 'complete'
                      ? 'ドラフト完了'
                      : draft.round % 2 === 1
                        ? 'ウェーバー（正順）'
                        : 'ウェーバー（逆順）'}
              </span>
              {activeRoster && draft.phase !== 'complete' && draft.phase !== 'bid_reveal' && (
                <span className="inline-flex items-center gap-1.5 text-sm font-black text-white">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: activeRoster.accentColor }}
                  />
                  {activeRoster.teamName} の指名
                  {!activeRoster.isHuman && (
                    <span className="text-xs font-semibold text-slate-400">（CPU思考中...）</span>
                  )}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              候補プール残り {pool.filter((c) => !draft.takenCardIds[c.id]).length}名 / 全 {pool.length}名
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canReroll && (
            <button
              type="button"
              onClick={onRerollPool}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-bold text-amber-300 transition hover:bg-amber-500/20"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              候補リロール ({draft.config.rerollLimit - draft.rerollsUsed})
            </button>
          )}
          {draft.phase !== 'complete' && (
            <button
              type="button"
              onClick={onAutoComplete}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
            >
              <FastForward className="h-3.5 w-3.5" />
              残りを自動指名
            </button>
          )}
          <button
            type="button"
            onClick={onBackToSetup}
            className="rounded-lg border border-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-400 hover:text-white"
          >
            設定に戻る
          </button>
        </div>
      </header>

      {/* Draft Complete Banner */}
      {draft.phase === 'complete' && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/40 bg-gradient-to-r from-emerald-950/60 via-slate-900 to-teal-950/50 p-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
              <Trophy className="h-5 w-5" /> 全20巡ドラフト完了！
            </div>
            <p className="text-xs text-slate-300">
              全{draft.config.teams.length}球団の20名ロスターが確定しました。次は開幕前オーダー（打順・先発ローテ・抑え）を確認してペナントレースへ進みましょう。
            </p>
          </div>
          <button
            type="button"
            onClick={onProceedToLineup}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
          >
            オーダー編成へ進む
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Reveal Panel */}
      {draft.phase === 'bid_reveal' && draft.lastReveal && (
        <section className="space-y-4 rounded-2xl border border-fuchsia-500/40 bg-slate-900/95 p-5 shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-black text-white">
              <Sparkles className="h-5 w-5 text-fuchsia-400" />
              第{draft.lastReveal.round}巡目 一斉オープン結果！
            </h2>
            <button
              type="button"
              onClick={onContinueReveal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-fuchsia-500 px-5 py-2.5 text-sm font-black text-white transition hover:bg-fuchsia-400"
            >
              {draft.pendingBidTeamIds.length > 0 ? '外れ再入札へ進む' : '次の巡目へ進む'}
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {draft.lastReveal.lotteries.map((lot) => {
              const winner = draft.rosters[lot.winnerTeamId];
              return (
                <div
                  key={lot.card.id}
                  className="rounded-xl border border-amber-400/50 bg-gradient-to-br from-amber-950/40 to-slate-950 p-4"
                >
                  <div className="mb-1 flex items-center gap-2">
                    <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                      競合抽選！
                    </span>
                    <span className="text-xs font-bold text-amber-200">
                      {lot.contenderTeamIds.length}球団競合
                    </span>
                  </div>
                  <div className="text-base font-black text-white">
                    {lot.card.name}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      ({lot.card.year} {lot.card.team})
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                    {lot.contenderTeamIds.map((tid) => {
                      const isWin = tid === lot.winnerTeamId;
                      return (
                        <span
                          key={tid}
                          className={`rounded-md border px-2 py-0.5 font-bold ${
                            isWin
                              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                              : 'border-slate-700 bg-slate-800 text-slate-400 line-through'
                          }`}
                        >
                          {draft.rosters[tid]?.teamName} {isWin ? '当選!' : 'ハズレ'}
                        </span>
                      );
                    })}
                  </div>
                  <div className="mt-2 text-xs font-bold text-emerald-300">
                    → {winner?.teamName} が交渉権獲得！
                  </div>
                </div>
              );
            })}

            {draft.lastReveal.uncontested.map((u) => (
              <div
                key={u.teamId}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
              >
                <div>
                  <div className="text-xs font-bold text-slate-400">
                    {draft.rosters[u.teamId]?.teamName}（単独確定）
                  </div>
                  <div className="text-sm font-black text-white">
                    {u.card.name}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      ({u.card.year} {u.card.team})
                    </span>
                  </div>
                </div>
                <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-300">
                  {SLOT_LABEL[u.slot]}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Remote Bid Status Bar */}
      {draft.phase === 'bid_select' && (remoteConnectedTeamIds?.size ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-500/30 bg-slate-900/85 px-4 py-2.5 text-xs">
          <span className="font-bold text-sky-300">入札状況:</span>
          {draft.pendingBidTeamIds
            .filter((id) => draft.rosters[id]?.isHuman)
            .map((id) => {
              const r = draft.rosters[id];
              const submitted = Boolean(draft.submittedBids[id]);
              const onPhone = isTeamRemote(id);
              return (
                <span
                  key={id}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-bold ${
                    submitted
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  }`}
                >
                  {onPhone && '📱 '}
                  {r?.teamName}: {submitted ? '入札済 ✓' : '選択中...'}
                </span>
              );
            })}
        </div>
      )}

      {/* Main Split Workspace */}
      {draft.phase !== 'bid_reveal' && (
        <div className="grid gap-4 xl:grid-cols-12">
          {/* Left: Candidate Browser */}
          <div className="space-y-3 xl:col-span-8">
            {/* Remote Waiting Overlay */}
            {(waitingForRemoteBid || waitingForRemoteWaiver) && activeRoster ? (
              <div className="flex min-h-[24rem] flex-col items-center justify-center gap-4 rounded-2xl border border-sky-500/40 bg-slate-900/95 p-8 text-center">
                <div className="text-4xl">📱</div>
                <div className="space-y-1">
                  <div className="text-xs font-bold tracking-widest text-sky-400">
                    REMOTE SMARTPHONE TURN
                  </div>
                  <h2 className="text-2xl font-black text-white">
                    {waitingForRemoteBid
                      ? 'スマホからの秘密入札を待機中...'
                      : `「${activeRoster.teamName}」（スマホ）が指名中...`}
                  </h2>
                  <p className="text-sm text-slate-400">
                    {waitingForRemoteBid
                      ? 'スマホ側で全員の入札が送信されると、自動で一斉オープンに進みます。'
                      : 'スマホで選手が選択されると自動で次へ進みます。'}
                  </p>
                </div>
                {activeTeamId && onToggleHostOverride && (
                  <button
                    type="button"
                    onClick={() => onToggleHostOverride(activeTeamId)}
                    className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-300 transition hover:bg-slate-700 hover:text-white"
                  >
                    親PCで「{activeRoster.teamName}」を代理操作する
                  </button>
                )}
              </div>
            ) : isPrivacyLocked && activeRoster ? (
              <div className="flex min-h-[24rem] flex-col items-center justify-center gap-4 rounded-2xl border border-amber-500/40 bg-slate-900/95 p-8 text-center">
                <EyeOff className="h-12 w-12 text-amber-400" />
                <div className="space-y-1">
                  <div className="text-xs font-bold tracking-widest text-amber-400">
                    HOTSEAT SECRET BID
                  </div>
                  <h2 className="text-2xl font-black text-white">
                    次は「{activeRoster.teamName}」の入札です
                  </h2>
                  <p className="text-sm text-slate-400">
                    他のプレイヤーは画面を見ないでください。準備ができたらボタンを押してください。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPrivacyUnlockedFor(turnKey)}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-6 py-3 text-sm font-black text-slate-950 transition hover:bg-amber-300"
                >
                  <Eye className="h-4 w-4" />
                  候補を表示して入札する
                </button>
              </div>
            ) : (
              <>
                {/* One-click remaining slot filter badges */}
                {slotCounts && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/80 p-3">
                    <button
                      type="button"
                      onClick={() => setPosFilter('ALL')}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                        posFilter === 'ALL'
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-white'
                      }`}
                    >
                      全枠
                    </button>
                    {badgeFilterItems.map((item) => {
                      const done = item.have >= item.need;
                      const active = posFilter === item.filter;
                      return (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => setPosFilter(item.filter)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold tabular-nums transition ${
                            active
                              ? 'border-sky-400 bg-sky-500/25 text-white'
                              : done
                                ? 'border-slate-800 bg-slate-950/60 text-slate-500'
                                : 'border-amber-500/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                          }`}
                        >
                          {item.label} {item.have}/{item.need}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Search & Quick Filters */}
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/80 p-3">
                  <div className="relative min-w-[12rem] flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-500" />
                    <input
                      type="search"
                      placeholder="選手名・球団名で検索..."
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex gap-1">
                    {(['ALL', 'BAT', 'PIT'] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setPosFilter(k)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                          posFilter === k
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                            : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-white'
                        }`}
                      >
                        {k === 'ALL' ? 'すべて' : k === 'BAT' ? '野手' : '投手'}
                      </button>
                    ))}
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={onlyNeeded}
                      onChange={(e) => setOnlyNeeded(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    指名可能のみ
                  </label>
                </div>

                {/* Candidate Table */}
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="ドラフト候補選手一覧"
                  className="table-scroll max-h-[62svh] rounded-2xl border border-slate-800 bg-slate-900/80"
                >
                  <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-left text-xs">
                    <thead className="bg-slate-950/95 text-[11px] font-bold text-slate-400">
                      <tr>
                        <th scope="col" className="border-b border-slate-800 px-3 py-2.5">選手</th>
                        <th scope="col" className="border-b border-slate-800 px-2 py-2.5">守/役</th>
                        <SortableTh label="年度" col="year" sortKey={sortKey} sortAsc={sortAsc} onSort={handleSort} />
                        <SortableTh label="総合" col="overall" sortKey={sortKey} sortAsc={sortAsc} onSort={handleSort} />
                        <SortableTh label="OPS+" col="ops_plus" sortKey={sortKey} sortAsc={sortAsc} onSort={handleSort} />
                        <SortableTh label="守備" col="defense" sortKey={sortKey} sortAsc={sortAsc} onSort={handleSort} />
                        <SortableTh label="FIP-" col="fip_minus" sortKey={sortKey} sortAsc={sortAsc} onSort={handleSort} />
                        <SortableTh label="K-BB%+" col="k_bb_pct_plus" sortKey={sortKey} sortAsc={sortAsc} onSort={handleSort} />
                        <th scope="col" className="border-b border-slate-800 px-2 py-2.5">パワプロ査定 / 成績</th>
                        <th scope="col" className="border-b border-slate-800 px-3 py-2.5 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {filteredCandidates.slice(0, 120).map((card) => {
                        const legal =
                          activeTeamId && activeIsHuman && draft.phase !== 'complete'
                            ? canDraftCard(draft, activeTeamId, card)
                            : false;
                        return (
                          <tr
                            key={card.id}
                            className="transition hover:bg-slate-800/60"
                          >
                            <td className="px-3 py-2">
                              <button
                                type="button"
                                onClick={() => setInspectedCard(card)}
                                className="flex items-center gap-2 text-left hover:underline"
                              >
                                <TierBadge tier={card.tier} />
                                <span>
                                  <span className="block font-bold text-white">
                                    {card.name}
                                    {!card.isQual && (
                                      <span className="ml-1 rounded bg-amber-500/20 px-1 text-[9px] font-bold text-amber-300">
                                        準
                                      </span>
                                    )}
                                  </span>
                                  <span className="text-[10px] text-slate-400">
                                    {card.team} ({card.league}) / {card.age}歳
                                  </span>
                                </span>
                              </button>
                            </td>
                            <td className="px-2 py-2">
                              <PosBadge
                                pos={card.kind === 'batter' ? card.primaryPos : card.naturalRole}
                              />
                            </td>
                            <td className="px-2 py-2 tabular-nums text-slate-300">{card.year}</td>
                            <td className="px-2 py-2 tabular-nums font-black text-emerald-300">
                              {card.overallScore.toFixed(0)}
                            </td>
                            <td className="px-2 py-2 tabular-nums font-bold text-amber-300">
                              {card.kind === 'batter' ? card.raw.ops_plus.toFixed(1) : '-'}
                            </td>
                            <td className="px-2 py-2 tabular-nums">
                              {card.kind === 'batter' ? (
                                <RankBadge compact rank={card.raw.defense_rank} value={card.raw.defense} />
                              ) : (
                                '-'
                              )}
                            </td>
                            <td className="px-2 py-2 tabular-nums font-bold text-sky-300">
                              {card.kind === 'pitcher' ? card.raw.fip_minus.toFixed(1) : '-'}
                            </td>
                            <td className="px-2 py-2 tabular-nums font-bold text-fuchsia-300">
                              {card.kind === 'pitcher' ? card.derivedKbbPctPlus.toFixed(1) : '-'}
                            </td>
                            <td className="px-2 py-2">
                              {card.kind === 'batter' ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <RankBadge compact label="ミ" rank={card.raw.meet_rank} value={card.raw.meet} />
                                  <RankBadge compact label="パ" rank={card.raw.power_rank} value={card.raw.power} />
                                  <RankBadge compact label="走" rank={card.raw.speed_rank} value={card.raw.speed} />
                                  <RankBadge compact label="捕" rank={card.raw.fielding_rank} value={card.raw.fielding} />
                                  <span className="text-[10px] tabular-nums text-slate-400">
                                    {formatAvg(card.raw.avg)} {card.raw.hr}HR
                                  </span>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <RankBadge compact label="球" rank={card.raw.stuff_rank} value={card.raw.stuff} />
                                  <RankBadge compact label="制" rank={card.raw.control_rank} value={card.raw.control} />
                                  <RankBadge compact label="ス" rank={card.raw.stamina_rank} value={card.raw.stamina} />
                                  <span className="text-[10px] tabular-nums text-slate-400">
                                    {card.raw.era.toFixed(2)} / {card.raw.ip.toFixed(0)}回
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                disabled={!legal}
                                onClick={() => handlePickCard(card)}
                                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-black text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                              >
                                {draft.phase === 'bid_select' ? '入札' : '指名'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredCandidates.length === 0 && (
                        <tr>
                          <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                            条件に一致する候補選手がいません。「指名可能のみ」を解除するか検索条件を調整してください。
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Right: Roster & Pick Log */}
          <aside className="xl:col-span-4">
            <div className="sticky top-4 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/90">
              <div className="grid grid-cols-2 border-b border-slate-800 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setSideTab('roster')}
                  className={`py-2.5 transition ${
                    sideTab === 'roster'
                      ? 'bg-slate-800 text-emerald-300'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {activeRoster ? `${activeRoster.teamName} ロスター` : 'ロスター'}
                </button>
                <button
                  type="button"
                  onClick={() => setSideTab('log')}
                  className={`py-2.5 transition ${
                    sideTab === 'log'
                      ? 'bg-slate-800 text-sky-300'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  指名履歴 ({draft.pickLog.length})
                </button>
              </div>

              <div className="max-h-[70svh] overflow-y-auto p-3">
                {sideTab === 'roster' ? (
                  <div className="grid grid-cols-2 gap-1.5">
                    {ALL_SLOTS.map((slot: RosterSlotKey) => {
                      const c = activeRoster?.slots[slot];
                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={!c}
                          onClick={() => c && setInspectedCard(c)}
                          className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[11px] transition ${
                            c
                              ? 'border-slate-700 bg-slate-950/90 hover:border-emerald-500/60'
                              : 'border-dashed border-slate-800 bg-slate-950/30 text-slate-600'
                          }`}
                        >
                          <span className="w-6 shrink-0 text-[10px] font-black text-slate-400">
                            {SLOT_LABEL[slot]}
                          </span>
                          {c ? (
                            <span className="min-w-0 flex-1 truncate">
                              <span className="block truncate font-bold text-white">{c.name}</span>
                              <span className="text-[9px] tabular-nums text-slate-400">
                                {c.year} {c.team}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[10px]">空き</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {[...draft.pickLog].reverse().map((log) => (
                      <div
                        key={log.pickNumber}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <span className="mr-1.5 font-mono text-[10px] text-slate-500">
                            R{log.round}
                          </span>
                          <span className="font-bold text-emerald-300">{log.teamName}</span>
                          <span className="mx-1 text-slate-600">→</span>
                          <span className="font-bold text-white">{log.card.name}</span>
                          <span className="ml-1 text-[10px] text-slate-400">
                            ({log.card.year})
                          </span>
                        </div>
                        <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                          {SLOT_LABEL[log.slot]}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}

      <PlayerCardModal
        card={inspectedCard}
        onClose={() => setInspectedCard(null)}
        actionLabel={
          inspectedCard && activeTeamId && activeIsHuman && draft.phase !== 'complete' && draft.phase !== 'bid_reveal'
            ? draft.phase === 'bid_select'
              ? 'この選手に入札する'
              : 'この選手を指名する'
            : undefined
        }
        actionDisabled={
          !(inspectedCard && activeTeamId && canDraftCard(draft, activeTeamId, inspectedCard))
        }
        onAction={handlePickCard}
      />
    </div>
  );
}

function SortableTh({
  label,
  col,
  sortKey,
  sortAsc,
  onSort,
}: {
  label: string;
  col: SortKey;
  sortKey: SortKey;
  sortAsc: boolean;
  onSort: (k: SortKey) => void;
}) {
  const active = sortKey === col;
  return (
    <th
      scope="col"
      aria-sort={active ? (sortAsc ? 'ascending' : 'descending') : undefined}
      className="border-b border-slate-800 p-0"
    >
      <button
        type="button"
        aria-description="Sortable"
        onClick={() => onSort(col)}
        className={`flex w-full items-center gap-0.5 px-2 py-2.5 font-bold whitespace-nowrap transition hover:text-white ${
          active ? 'text-emerald-300' : 'text-slate-400'
        }`}
      >
        {label}
        {active &&
          (sortAsc ? (
            <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
          ))}
      </button>
    </th>
  );
}
