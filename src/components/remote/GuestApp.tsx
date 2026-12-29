import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  CheckCircle2,
  ClipboardList,
  Loader2,
  LogOut,
  Search,
  Smartphone,
  Sparkles,
  Trophy,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { PlayerCard, RosterSlotKey } from '../../types/player';
import { ALL_SLOTS, SLOT_LABEL, type BatterCard, type PitcherCard } from '../../types/player';
import { normalizeName } from '../../data/loader';
import { findOpenSlotForCard, getRosterSlotCounts } from '../../engine/cpuAi';
import { getReplaceableSlotsForCard } from '../../engine/transactionEngine';
import {
  normalizeRoomCode,
  type HostToGuestMessage,
  type RemoteRoomSnapshot,
} from '../../remote/protocol';
import {
  createPeerGuest,
  type GuestConnStatus,
  type PeerGuestHandle,
} from '../../remote/peerGuest';
import { PosBadge, RankBadge, TierBadge, formatAvg } from '../ui/RankBadge';
import { PlayerCardModal } from '../ui/PlayerCardModal';

type PosFilter = 'ALL' | 'BAT' | 'PIT' | '捕' | '一' | '二' | '三' | '遊' | '外' | 'SP' | 'RP' | 'CL';
type SortKey = 'overall' | 'ops_plus' | 'defense' | 'fip_minus' | 'k_bb_pct_plus';

interface GuestAppProps {
  initialRoomCode: string | null;
  onExitToHost: () => void;
}

const SESSION_KEY_PREFIX = 'yakyusim_guest_team_';

export function GuestApp({ initialRoomCode, onExitToHost }: GuestAppProps) {
  const [roomCodeInput, setRoomCodeInput] = useState(initialRoomCode ?? '');
  const [connectedRoom, setConnectedRoom] = useState<string | null>(
    initialRoomCode,
  );
  const [connStatus, setConnStatus] = useState<GuestConnStatus>('disconnected');
  const [connError, setConnError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RemoteRoomSnapshot | null>(null);
  const [pool, setPool] = useState<PlayerCard[]>([]);
  const [myTeamId, setMyTeamId] = useState<string | null>(null);
  const [nickname, setNickname] = useState('');
  const [errorToast, setErrorToast] = useState<string | null>(null);

  // Draft UI states
  const [tab, setTab] = useState<'pool' | 'roster'>('pool');
  const [posFilter, setPosFilter] = useState<PosFilter>('ALL');
  const [searchText, setSearchText] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('overall');
  const [onlyLegal, setOnlyLegal] = useState(true);
  const [inspectedCard, setInspectedCard] = useState<PlayerCard | null>(null);
  const [selectedForeignCard, setSelectedForeignCard] = useState<PlayerCard | null>(null);

  const guestRef = useRef<PeerGuestHandle | null>(null);

  useEffect(() => {
    if (!connectedRoom) return;
    const savedTeam = sessionStorage.getItem(SESSION_KEY_PREFIX + connectedRoom) ?? undefined;

    const handle = createPeerGuest(connectedRoom, {
      onStatusChange: (status, err) => {
        setConnStatus(status);
        setConnError(err ?? null);
        if (status === 'connected') {
          handle.send({
            type: 'HELLO',
            guestName: nickname || undefined,
            reclaimTeamId: savedTeam,
          });
        }
      },
      onMessage: (msg: HostToGuestMessage) => {
        if (msg.type === 'STATE_SYNC') {
          setSnapshot(msg.snapshot);
        } else if (msg.type === 'POOL_SYNC') {
          setPool(msg.cards);
        } else if (msg.type === 'CLAIM_ACK') {
          if (msg.ok) {
            setMyTeamId(msg.teamId);
            sessionStorage.setItem(SESSION_KEY_PREFIX + connectedRoom, msg.teamId);
            setErrorToast(null);
          } else {
            setErrorToast(msg.reason ?? 'チームを選択できませんでした');
          }
        } else if (msg.type === 'ERROR_MSG') {
          setErrorToast(msg.message);
        }
      },
    });
    guestRef.current = handle;

    return () => {
      handle.destroy();
      guestRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectedRoom]);

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeRoomCode(roomCodeInput);
    if (norm.length < 4) return;
    setSnapshot(null);
    setPool([]);
    setMyTeamId(null);
    setConnectedRoom(norm);
  };

  const handleClaimTeam = (teamId: string) => {
    guestRef.current?.send({
      type: 'CLAIM_TEAM',
      teamId,
      guestName: nickname.trim() || undefined,
    });
  };

  const draft = snapshot?.draft;
  const myRoster = myTeamId && draft ? draft.rosters[myTeamId] : null;
  const mySlotCounts = myRoster ? getRosterSlotCounts(myRoster) : null;

  const canPickCard = (card: PlayerCard): boolean => {
    if (!draft || !myTeamId || !myRoster) return false;
    if (draft.takenCardIds[card.id]) return false;
    if (draft.noDuplicatePlayer) {
      const owners = draft.usedPlayerKeys[card.playerKey];
      if (owners && owners.length > 0) {
        if (draft.mode === 'shared' || owners.includes(myTeamId)) return false;
      }
    }
    return findOpenSlotForCard(myRoster, card) !== null;
  };

  const isMyBidPending =
    Boolean(draft && myTeamId) &&
    draft!.phase === 'bid_select' &&
    draft!.pendingBidTeamIds.includes(myTeamId!) &&
    !draft!.submittedBidTeamIds.includes(myTeamId!);

  const isMyBidSubmitted =
    Boolean(draft && myTeamId) &&
    draft!.phase === 'bid_select' &&
    draft!.submittedBidTeamIds.includes(myTeamId!);

  const isMyWaiverTurn =
    Boolean(draft && myTeamId) &&
    draft!.phase === 'waiver_pick' &&
    draft!.activeWaiverTeamId === myTeamId;

  const filteredCandidates = useMemo(() => {
    if (!draft) return [];
    const q = normalizeName(searchText);
    const list = pool.filter((card) => {
      if (draft.takenCardIds[card.id]) return false;
      if (onlyLegal && !canPickCard(card)) return false;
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

    list.sort((a, b) => {
      if (sortKey === 'ops_plus') {
        const av = a.kind === 'batter' ? a.raw.ops_plus : -999;
        const bv = b.kind === 'batter' ? b.raw.ops_plus : -999;
        return bv - av;
      }
      if (sortKey === 'defense') {
        const av = a.kind === 'batter' ? a.raw.defense * 0.7 + a.raw.fielding * 0.3 : -999;
        const bv = b.kind === 'batter' ? b.raw.defense * 0.7 + b.raw.fielding * 0.3 : -999;
        return bv - av;
      }
      if (sortKey === 'fip_minus') {
        const av = a.kind === 'pitcher' ? a.raw.fip_minus : 999;
        const bv = b.kind === 'pitcher' ? b.raw.fip_minus : 999;
        return av - bv;
      }
      if (sortKey === 'k_bb_pct_plus') {
        const av = a.kind === 'pitcher' ? a.derivedKbbPctPlus : -999;
        const bv = b.kind === 'pitcher' ? b.derivedKbbPctPlus : -999;
        return bv - av;
      }
      return b.overallScore - a.overallScore;
    });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, draft, myRoster, myTeamId, searchText, posFilter, sortKey, onlyLegal]);

  const handleActionPick = (card: PlayerCard) => {
    if (!myTeamId) return;
    if (isMyBidPending) {
      guestRef.current?.send({ type: 'SUBMIT_BID', teamId: myTeamId, cardId: card.id });
    } else if (isMyWaiverTurn) {
      guestRef.current?.send({ type: 'SUBMIT_WAIVER', teamId: myTeamId, cardId: card.id });
    }
  };

  const updateMyLineup = (
    nextSlots: Partial<Record<RosterSlotKey, PlayerCard>>,
    battingOrder: RosterSlotKey[],
    rotationOrder: RosterSlotKey[],
    bullpenOrder: RosterSlotKey[],
    closerSlot: RosterSlotKey,
  ) => {
    if (!myTeamId) return;
    guestRef.current?.send({
      type: 'UPDATE_LINEUP',
      teamId: myTeamId,
      slots: nextSlots,
      battingOrder,
      rotationOrder,
      bullpenOrder,
      closerSlot,
    });
  };

  // --- 1. Room Code Entry Screen ---
  if (!connectedRoom || connStatus === 'error' || !snapshot) {
    return (
      <div className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-5 px-4 py-8">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-sky-500/40 bg-sky-500/15 text-sky-300">
            <Smartphone className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-black text-white">スマホ参加モード</h1>
          <p className="text-xs text-slate-400">
            親PCに表示された6桁のルームコードを入力してドラフトに参加できます。
          </p>
        </div>

        <form
          onSubmit={handleConnect}
          className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-5"
        >
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-300">ルームコード</span>
            <input
              type="text"
              value={roomCodeInput}
              onChange={(e) => setRoomCodeInput(normalizeRoomCode(e.target.value))}
              placeholder="例: AB3K7P"
              maxLength={6}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-center font-mono text-2xl font-black tracking-[0.25em] text-emerald-300 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-300">ニックネーム（任意）</span>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="例: たろう"
              maxLength={12}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </label>

          {connStatus === 'connecting' && (
            <div className="flex items-center justify-center gap-2 rounded-xl bg-sky-500/10 py-2.5 text-xs font-bold text-sky-300">
              <Loader2 className="h-4 w-4 animate-spin" />
              親PCに接続中...
            </div>
          )}

          {connError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-200">
              {connError}
            </div>
          )}

          <button
            type="submit"
            disabled={normalizeRoomCode(roomCodeInput).length < 4}
            className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
          >
            {connectedRoom && connStatus === 'connecting' ? '再接続する' : 'ルームに接続'}
          </button>
        </form>

        <button
          type="button"
          onClick={onExitToHost}
          className="text-center text-xs text-slate-400 hover:text-white"
        >
          ← 親PC画面に戻る
        </button>
      </div>
    );
  }

  // --- 2. Team Slot Selection Screen ---
  if (!myTeamId) {
    const humanTeams = snapshot.teams.filter((t) => t.isHuman);
    return (
      <div className="mx-auto max-w-md space-y-5 px-4 py-8">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">
            <Wifi className="h-3.5 w-3.5" />
            ROOM: {snapshot.roomCode}
          </span>
          <button
            type="button"
            onClick={() => {
              setConnectedRoom(null);
              setSnapshot(null);
            }}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            切断
          </button>
        </div>

        <div className="space-y-1 text-center">
          <h1 className="text-xl font-black text-white">担当チームを選択</h1>
          <p className="text-xs text-slate-400">{snapshot.filterSummary}</p>
        </div>

        {errorToast && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
            {errorToast}
          </div>
        )}

        <div className="space-y-2.5">
          {humanTeams.map((t) => (
            <button
              key={t.teamId}
              type="button"
              disabled={t.connected}
              onClick={() => handleClaimTeam(t.teamId)}
              className="flex w-full items-center justify-between rounded-2xl border border-slate-700 bg-slate-900 p-4 text-left transition hover:border-emerald-400 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span className="flex items-center gap-3">
                <span
                  className="h-4 w-4 rounded-full"
                  style={{ backgroundColor: t.accentColor }}
                />
                <span className="text-base font-black text-white">{t.teamName}</span>
              </span>
              {t.connected ? (
                <span className="rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-400">
                  接続済
                </span>
              ) : (
                <span className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-black text-slate-950">
                  参加する
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const myTeamInfo = snapshot.teams.find((t) => t.teamId === myTeamId);

  // --- 3. Setup Lobby ---
  if (snapshot.screen === 'setup' || !draft) {
    return (
      <div className="mx-auto max-w-md space-y-5 px-4 py-8">
        <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/90 p-5 text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            参加完了・待機中
          </div>
          <h1 className="text-2xl font-black text-white">{myTeamInfo?.teamName}</h1>
          <p className="text-xs text-slate-400">
            現在の縛り: {snapshot.filterSummary}
          </p>
          <div className="flex items-center justify-center gap-2 rounded-xl bg-slate-950/70 py-3 text-xs font-bold text-sky-300">
            <Loader2 className="h-4 w-4 animate-spin" />
            親PCがドラフトを開始するまでお待ちください...
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
            <Users className="h-4 w-4 text-slate-400" />
            参加状況（ROOM: {snapshot.roomCode}）
          </div>
          {snapshot.teams.map((t) => (
            <div
              key={t.teamId}
              className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2 text-xs"
            >
              <span className="flex items-center gap-2 font-bold text-white">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: t.accentColor }} />
                {t.teamName}
              </span>
              <span className="text-[11px] text-slate-400">
                {t.connected ? '📱 接続済' : t.isHuman ? '親PC' : 'CPU'}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // --- 4. Season / Awards View ---
  if (snapshot.screen === 'season' || snapshot.screen === 'awards') {
    const s = snapshot.season;
    const fEv = s?.activeForeignDraft ?? null;
    const mySeasonRoster = myTeamId && s?.rosters ? s.rosters[myTeamId] : null;
    const isMyForeignTurn = Boolean(
      fEv && myTeamId && fEv.orderTeamIds[fEv.currentIndex] === myTeamId,
    );

    if (fEv && mySeasonRoster) {
      const currentTeam = snapshot.teams.find(
        (t) => t.teamId === fEv.orderTeamIds[fEv.currentIndex],
      );
      return (
        <div className="mx-auto max-w-md space-y-3 px-3 py-4">
          <header className="rounded-2xl border border-fuchsia-500/50 bg-fuchsia-950/40 p-3 text-center">
            <div className="text-[10px] font-black tracking-widest text-fuchsia-300">
              強制イベント・逆ウェーバー順
            </div>
            <h1 className="text-base font-black text-white">{fEv.title}</h1>
            <div
              className={`mt-2 rounded-lg px-3 py-1.5 text-xs font-black ${
                isMyForeignTurn
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-900 text-slate-300'
              }`}
            >
              {isMyForeignTurn
                ? '🎯 あなたの順番！助っ人1名を選択'
                : `⏳ ${currentTeam?.teamName ?? '他チーム'} が選択中...`}
            </div>
          </header>

          <div className="space-y-2">
            {fEv.pool.map((card) => {
              const replaceable = getReplaceableSlotsForCard(mySeasonRoster, card);
              const isPicked = selectedForeignCard?.id === card.id;
              return (
                <div
                  key={card.id}
                  className="rounded-2xl border border-slate-800 bg-slate-900 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <TierBadge tier={card.tier} />
                        <PosBadge
                          pos={card.kind === 'batter' ? card.primaryPos : card.naturalRole}
                        />
                        <span className="truncate text-sm font-black text-white">
                          {card.name}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px] tabular-nums text-slate-400">
                        {card.year} {card.team} /{' '}
                        {card.kind === 'batter'
                          ? `OPS+ ${card.raw.ops_plus.toFixed(1)}`
                          : `FIP- ${card.raw.fip_minus.toFixed(1)}`}
                      </div>
                    </div>
                    {!isPicked && (
                      <button
                        type="button"
                        disabled={!isMyForeignTurn || replaceable.length === 0}
                        onClick={() => setSelectedForeignCard(card)}
                        className="shrink-0 rounded-xl bg-fuchsia-500 px-3 py-2 text-xs font-black text-white disabled:bg-slate-800 disabled:text-slate-500"
                      >
                        選ぶ
                      </button>
                    )}
                  </div>
                  {isPicked && isMyForeignTurn && (
                    <div className="space-y-1 rounded-xl border border-amber-400/40 bg-slate-950 p-2">
                      <div className="text-[10px] font-bold text-amber-300">
                        入替する選手を選択:
                      </div>
                      {replaceable.map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => {
                            if (!myTeamId) return;
                            guestRef.current?.send({
                              type: 'PICK_FOREIGN_DRAFT',
                              teamId: myTeamId,
                              cardId: card.id,
                              replaceSlot: slot,
                            });
                            setSelectedForeignCard(null);
                          }}
                          className="flex w-full items-center justify-between rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                        >
                          <span>
                            {SLOT_LABEL[slot]}: {mySeasonRoster.slots[slot]?.name}
                          </span>
                          <span className="font-black text-amber-300">入替 →</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSelectedForeignCard(null)}
                        className="w-full text-[10px] text-slate-400"
                      >
                        キャンセル
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-md space-y-4 px-3 py-5">
        <header className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-center">
          <div className="text-[11px] font-bold text-amber-300">
            {s?.isComplete ? 'ペナントレース終了' : `シーズン進行中 (${s?.nextDayIndex ?? 0}/${s?.totalDays ?? 143})`}
          </div>
          {s?.isComplete && s.standings[0] && (
            <div className="mt-1 flex items-center justify-center gap-2 text-xl font-black text-white">
              <Trophy className="h-5 w-5 text-amber-400" />
              {s.standings[0].teamName} 優勝！
            </div>
          )}
          {s?.mvp && (
            <div className="mt-2 rounded-lg bg-fuchsia-950/40 px-3 py-1.5 text-[11px] font-bold text-fuchsia-200">
              MVP: {s.mvp.playerName} ({s.mvp.year}) {s.mvp.detail}
            </div>
          )}
        </header>

        {s && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3">
            <h2 className="mb-2 text-xs font-bold text-slate-300">順位表</h2>
            <div className="space-y-1.5 text-xs tabular-nums">
              {s.standings.map((row, idx) => (
                <div
                  key={row.teamId}
                  className={`flex items-center justify-between rounded-lg px-2.5 py-2 ${
                    row.teamId === myTeamId
                      ? 'border border-emerald-500/50 bg-emerald-950/40'
                      : 'bg-slate-950/60'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="w-4 font-black text-amber-300">{idx + 1}</span>
                    <span className="font-bold text-white">{row.teamName}</span>
                  </div>
                  <div className="text-right">
                    <span className="font-bold text-emerald-300">{row.w}</span>-
                    <span className="font-bold text-rose-300">{row.l}</span>-
                    <span className="text-slate-400">{row.t}</span>
                    <span className="ml-2 text-slate-300">{formatAvg(row.winPct)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- 5. Mobile Lineup Editor ---
  if (snapshot.screen === 'lineup' && myRoster) {
    const swapIn = (list: RosterSlotKey[], i: number, j: number) => {
      if (j < 0 || j >= list.length) return list;
      const copy = [...list];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    };
    const dhCard = myRoster.slots.DH as BatterCard | undefined;
    return (
      <div className="mx-auto max-w-md space-y-4 px-3 py-5">
        <header className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <div className="text-[11px] font-bold text-sky-300">開幕前オーダー編成</div>
          <h1 className="text-lg font-black text-white">{myRoster.teamName}</h1>
          <p className="text-[11px] text-slate-400">変更は即座に親PCへ同期されます。</p>
        </header>

        <section className="space-y-1.5 rounded-2xl border border-slate-800 bg-slate-900 p-3">
          <h2 className="mb-2 text-xs font-bold text-emerald-300">打順（1〜9番）</h2>
          {myRoster.battingOrder.map((slot, idx) => {
            const card = myRoster.slots[slot] as BatterCard | undefined;
            if (!card) return null;
            return (
              <div
                key={slot}
                className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/80 px-2.5 py-2"
              >
                <span className="w-5 text-center text-xs font-black text-emerald-300 tabular-nums">
                  {idx + 1}
                </span>
                <PosBadge pos={slot === 'DH' ? 'DH' : card.primaryPos} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-white">{card.name}</div>
                  <div className="text-[10px] tabular-nums text-slate-400">
                    OPS+ {card.raw.ops_plus.toFixed(0)} / 守{card.raw.defense} / 捕{card.raw.fielding}
                  </div>
                </div>
                {slot !== 'DH' && dhCard && dhCard.primaryPos === card.primaryPos && (
                  <button
                    type="button"
                    onClick={() =>
                      updateMyLineup(
                        { ...myRoster.slots, [slot]: dhCard, DH: card },
                        myRoster.battingOrder.map((s) =>
                          s === slot ? 'DH' : s === 'DH' ? slot : s,
                        ),
                        myRoster.rotationOrder,
                        myRoster.bullpenOrder,
                        myRoster.closerSlot,
                      )
                    }
                    className="rounded border border-violet-500/40 bg-violet-500/15 p-1 text-violet-300"
                    title="DH入替"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  </button>
                )}
                <div className="flex flex-col">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() =>
                      updateMyLineup(
                        myRoster.slots,
                        swapIn(myRoster.battingOrder, idx, idx - 1),
                        myRoster.rotationOrder,
                        myRoster.bullpenOrder,
                        myRoster.closerSlot,
                      )
                    }
                    className="p-0.5 text-slate-400 disabled:opacity-25"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === myRoster.battingOrder.length - 1}
                    onClick={() =>
                      updateMyLineup(
                        myRoster.slots,
                        swapIn(myRoster.battingOrder, idx, idx + 1),
                        myRoster.rotationOrder,
                        myRoster.bullpenOrder,
                        myRoster.closerSlot,
                      )
                    }
                    className="p-0.5 text-slate-400 disabled:opacity-25"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </section>

        <section className="space-y-1.5 rounded-2xl border border-slate-800 bg-slate-900 p-3">
          <h2 className="mb-2 text-xs font-bold text-rose-300">抑え・先発ローテ</h2>
          {(() => {
            const closer = myRoster.slots[myRoster.closerSlot] as PitcherCard | undefined;
            return closer ? (
              <div className="mb-2 rounded-xl border border-fuchsia-500/40 bg-fuchsia-950/30 px-3 py-2 text-xs">
                <span className="mr-2 font-black text-fuchsia-300">守護神</span>
                <span className="font-bold text-white">{closer.name}</span>
                <span className="ml-2 text-[10px] text-fuchsia-200/80">
                  FIP- {closer.raw.fip_minus.toFixed(0)}
                </span>
              </div>
            ) : null;
          })()}
          {myRoster.rotationOrder.map((slot, idx) => {
            const p = myRoster.slots[slot] as PitcherCard | undefined;
            if (!p) return null;
            return (
              <div
                key={slot}
                className="flex items-center justify-between rounded-lg bg-slate-950/70 px-3 py-1.5 text-xs"
              >
                <span className="truncate font-bold text-white">
                  <span className="mr-2 text-rose-300">先{idx + 1}</span>
                  {p.name}
                </span>
                <span className="text-[10px] tabular-nums text-sky-300">
                  FIP- {p.raw.fip_minus.toFixed(0)}
                </span>
              </div>
            );
          })}
        </section>
      </div>
    );
  }

  // --- 6. Mobile Draft Controller ---
  const activeWaiverTeam = draft.activeWaiverTeamId
    ? snapshot.teams.find((t) => t.teamId === draft.activeWaiverTeamId)
    : null;

  const badgeItems: { label: string; have: number; need: number; filter: PosFilter }[] = mySlotCounts
    ? [
        { label: '捕', have: mySlotCounts.C, need: 1, filter: '捕' },
        { label: '一', have: mySlotCounts['1B'], need: 1, filter: '一' },
        { label: '二', have: mySlotCounts['2B'], need: 1, filter: '二' },
        { label: '三', have: mySlotCounts['3B'], need: 1, filter: '三' },
        { label: '遊', have: mySlotCounts.SS, need: 1, filter: '遊' },
        { label: '外', have: mySlotCounts.OF, need: 3, filter: '外' },
        { label: 'DH', have: mySlotCounts.DH, need: 1, filter: 'BAT' },
        { label: '先', have: mySlotCounts.SP, need: 6, filter: 'SP' },
        { label: '中', have: mySlotCounts.RP, need: 4, filter: 'RP' },
        { label: '抑', have: mySlotCounts.CL, need: 1, filter: 'CL' },
      ]
    : [];

  return (
    <div className="mx-auto flex min-h-svh max-w-lg flex-col pb-20">
      {/* Sticky Mobile Header */}
      <header className="sticky top-0 z-20 space-y-2 border-b border-slate-800 bg-slate-950/95 p-3 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-slate-900 px-2 py-1 text-xs font-black tabular-nums text-emerald-400 border border-slate-800">
              R{draft.round}/{draft.totalRounds}
            </span>
            <span className="truncate text-sm font-black text-white">
              {myTeamInfo?.teamName}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400">
            {connStatus === 'connected' ? (
              <Wifi className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-rose-400" />
            )}
            {snapshot.roomCode}
          </span>
        </div>

        {/* Turn Status Banner */}
        <div
          className={`rounded-xl px-3 py-2 text-xs font-black text-center ${
            draft.phase === 'bid_reveal'
              ? 'bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-500/40'
              : isMyBidPending
                ? 'bg-amber-400 text-slate-950'
                : isMyWaiverTurn
                  ? 'bg-emerald-500 text-slate-950'
                  : isMyBidSubmitted
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                    : 'bg-slate-900 text-slate-300 border border-slate-800'
          }`}
        >
          {draft.phase === 'complete'
            ? 'ドラフト完了！親PCの画面を見てください'
            : draft.phase === 'bid_reveal'
              ? '一斉オープン中！抽選結果を確認'
              : isMyBidPending
                ? draft.isHazureBid
                  ? '外れ再入札：1名選んで「入札」してください'
                  : '秘密入札：1名選んで「入札」してください'
                : isMyBidSubmitted
                  ? '✅ 入札送信済！他のプレイヤーを待機中...'
                  : isMyWaiverTurn
                    ? '🎯 あなたの指名ターン！1名選んで「指名」'
                    : `⏳ ${activeWaiverTeam?.teamName ?? '他チーム'} が指名中...`}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 space-y-3 p-3">
        {draft.phase === 'bid_reveal' && draft.lastReveal && (
          <section className="space-y-2 rounded-2xl border border-fuchsia-500/40 bg-slate-900 p-3">
            <div className="flex items-center gap-1.5 text-xs font-black text-fuchsia-300">
              <Sparkles className="h-4 w-4" />
              第{draft.lastReveal.round}巡目 抽選結果
            </div>
            {draft.lastReveal.lotteries.map((lot) => (
              <div
                key={lot.card.id}
                className="rounded-xl border border-amber-400/40 bg-amber-950/30 p-2.5 text-xs"
              >
                <div className="font-black text-white">
                  {lot.card.name} ({lot.card.year})
                </div>
                <div className="mt-1 text-[11px] text-emerald-300 font-bold">
                  当選: {draft.rosters[lot.winnerTeamId]?.teamName}
                </div>
              </div>
            ))}
            {draft.lastReveal.uncontested.map((u) => (
              <div
                key={u.teamId}
                className="flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-2 text-xs"
              >
                <span className="font-bold text-slate-300">
                  {draft.rosters[u.teamId]?.teamName}
                </span>
                <span className="font-bold text-white">
                  {u.card.name} ({SLOT_LABEL[u.slot]})
                </span>
              </div>
            ))}
          </section>
        )}

        {tab === 'pool' && draft.phase !== 'bid_reveal' && (
          <>
            {/* Horizontal Slot Filter Chips */}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setPosFilter('ALL')}
                className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                  posFilter === 'ALL'
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400'
                }`}
              >
                全枠
              </button>
              {badgeItems.map((item) => {
                const done = item.have >= item.need;
                const active = posFilter === item.filter;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setPosFilter(item.filter)}
                    className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-bold tabular-nums ${
                      active
                        ? 'border-sky-400 bg-sky-500/25 text-white'
                        : done
                          ? 'border-slate-800 bg-slate-950 text-slate-600'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    {item.label} {item.have}/{item.need}
                  </button>
                );
              })}
            </div>

            {/* Search & Sort Row */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-500" />
                <input
                  type="search"
                  placeholder="選手・球団検索"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 py-1.5 pl-8 pr-2 text-xs text-white placeholder:text-slate-500"
                />
              </div>
              <select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                aria-label="並び替え"
                className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs font-bold text-slate-200"
              >
                <option value="overall">総合順</option>
                <option value="ops_plus">OPS+順</option>
                <option value="defense">守備順</option>
                <option value="fip_minus">FIP-順</option>
                <option value="k_bb_pct_plus">K-BB%+順</option>
              </select>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>表示 {filteredCandidates.length}名</span>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={onlyLegal}
                  onChange={(e) => setOnlyLegal(e.target.checked)}
                  className="accent-emerald-500"
                />
                指名可能のみ
              </label>
            </div>

            {/* Candidate Cards */}
            <div className="space-y-2">
              {filteredCandidates.slice(0, 60).map((card) => {
                const legal = canPickCard(card);
                const canAct = legal && (isMyBidPending || isMyWaiverTurn);
                return (
                  <div
                    key={card.id}
                    className="flex items-center gap-2.5 rounded-2xl border border-slate-800 bg-slate-900/90 p-3"
                  >
                    <button
                      type="button"
                      onClick={() => setInspectedCard(card)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <TierBadge tier={card.tier} />
                        <PosBadge
                          pos={card.kind === 'batter' ? card.primaryPos : card.naturalRole}
                        />
                        <span className="truncate text-sm font-black text-white">
                          {card.name}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400 tabular-nums">
                        {card.year} {card.team} ({card.age}歳) / 総合{' '}
                        <span className="font-bold text-emerald-300">
                          {card.overallScore.toFixed(0)}
                        </span>
                        {card.kind === 'batter' ? (
                          <span className="ml-1.5 font-bold text-amber-300">
                            OPS+ {card.raw.ops_plus.toFixed(1)}
                          </span>
                        ) : (
                          <span className="ml-1.5 font-bold text-sky-300">
                            FIP- {card.raw.fip_minus.toFixed(1)}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {card.kind === 'batter' ? (
                          <>
                            <RankBadge compact label="ミ" rank={card.raw.meet_rank} value={card.raw.meet} />
                            <RankBadge compact label="パ" rank={card.raw.power_rank} value={card.raw.power} />
                            <RankBadge compact label="守" rank={card.raw.defense_rank} value={card.raw.defense} />
                            <RankBadge compact label="捕" rank={card.raw.fielding_rank} value={card.raw.fielding} />
                          </>
                        ) : (
                          <>
                            <RankBadge compact label="球" rank={card.raw.stuff_rank} value={card.raw.stuff} />
                            <RankBadge compact label="制" rank={card.raw.control_rank} value={card.raw.control} />
                            <RankBadge compact label="ス" rank={card.raw.stamina_rank} value={card.raw.stamina} />
                          </>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      disabled={!canAct}
                      onClick={() => handleActionPick(card)}
                      className="shrink-0 rounded-xl bg-emerald-500 px-3.5 py-2.5 text-xs font-black text-slate-950 transition hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      {isMyBidPending ? '入札' : '指名'}
                    </button>
                  </div>
                );
              })}
              {pool.length === 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-900 p-6 text-center text-xs text-slate-400">
                  候補プールを受信中...
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'roster' && myRoster && (
          <div className="grid grid-cols-2 gap-1.5">
            {ALL_SLOTS.map((slot) => {
              const c = myRoster.slots[slot];
              return (
                <button
                  key={slot}
                  type="button"
                  disabled={!c}
                  onClick={() => c && setInspectedCard(c)}
                  className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs ${
                    c
                      ? 'border-slate-700 bg-slate-900'
                      : 'border-dashed border-slate-800 bg-slate-950/40 text-slate-600'
                  }`}
                >
                  <span className="w-6 shrink-0 text-[10px] font-black text-slate-400">
                    {SLOT_LABEL[slot]}
                  </span>
                  {c ? (
                    <span className="min-w-0 truncate">
                      <span className="block truncate font-bold text-white">{c.name}</span>
                      <span className="text-[10px] text-slate-400">{c.year}</span>
                    </span>
                  ) : (
                    <span className="text-[10px]">空き</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Bottom Tab Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-2 border-t border-slate-800 bg-slate-950/95 backdrop-blur">
        <button
          type="button"
          onClick={() => setTab('pool')}
          className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-bold ${
            tab === 'pool' ? 'text-emerald-300' : 'text-slate-500'
          }`}
        >
          <Search className="h-4 w-4" />
          候補選手
        </button>
        <button
          type="button"
          onClick={() => setTab('roster')}
          className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-bold ${
            tab === 'roster' ? 'text-sky-300' : 'text-slate-500'
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          自ロスター ({mySlotCounts?.total ?? 0}/20)
        </button>
      </nav>

      <PlayerCardModal
        card={inspectedCard}
        onClose={() => setInspectedCard(null)}
        actionLabel={
          inspectedCard && canPickCard(inspectedCard) && (isMyBidPending || isMyWaiverTurn)
            ? isMyBidPending
              ? 'この選手に入札する'
              : 'この選手を指名する'
            : undefined
        }
        onAction={handleActionPick}
      />
    </div>
  );
}
