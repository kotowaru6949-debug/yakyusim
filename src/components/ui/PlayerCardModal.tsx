import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { PlayerCard } from '../../types/player';
import { PosBadge, RankBadge, TierBadge, formatAvg } from './RankBadge';

interface PlayerCardModalProps {
  card: PlayerCard | null;
  onClose: () => void;
  actionLabel?: string;
  onAction?: (card: PlayerCard) => void;
  actionDisabled?: boolean;
}

export function PlayerCardModal({
  card,
  onClose,
  actionLabel,
  onAction,
  actionDisabled,
}: PlayerCardModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (card && !dialog.open) {
      dialog.showModal();
    } else if (!card && dialog.open) {
      dialog.close();
    }
  }, [card]);

  // Fallback light dismiss for browsers without <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="player-modal-title"
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {card && (
        <div className="w-[min(92vw,42rem)] overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-slate-800 bg-gradient-to-r from-slate-900 via-slate-800/80 to-slate-900 p-5">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <TierBadge tier={card.tier} />
                <PosBadge
                  pos={card.kind === 'batter' ? card.primaryPos : card.naturalRole}
                />
                <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-300 tabular-nums">
                  {card.year}年 / {card.team}（{card.league}）
                </span>
                {!card.isQual && (
                  <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                    準規定
                  </span>
                )}
              </div>
              <h1
                id="player-modal-title"
                className="text-2xl font-black tracking-tight text-white"
              >
                {card.name}
                <span className="ml-2 text-sm font-medium text-slate-400">
                  （{card.age}歳）
                </span>
              </h1>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Body */}
          <div className="max-h-[65svh] space-y-5 overflow-y-auto p-5">
            {card.kind === 'batter' ? (
              <>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <StatBox label="OPS+" value={card.raw.ops_plus.toFixed(1)} accent="emerald" />
                  <StatBox label="打率" value={formatAvg(card.raw.avg)} />
                  <StatBox label="本塁打" value={`${card.raw.hr}`} />
                  <StatBox label="打点" value={`${card.raw.rbi}`} />
                  <StatBox label="OPS" value={card.raw.ops.toFixed(3)} />
                  <StatBox label="出塁率" value={formatAvg(card.raw.obp)} />
                  <StatBox label="盗塁" value={`${card.raw.sb}`} />
                  <StatBox label="wSB" value={card.raw.wsb.toFixed(2)} />
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                  <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
                    パワプロ風査定
                  </h2>
                  <div className="flex flex-wrap gap-3">
                    <RankBadge label="ミート" rank={card.raw.meet_rank} value={card.raw.meet} />
                    <RankBadge label="パワー" rank={card.raw.power_rank} value={card.raw.power} />
                    <RankBadge label="走力" rank={card.raw.speed_rank} value={card.raw.speed} />
                    <RankBadge label="守備" rank={card.raw.defense_rank} value={card.raw.defense} />
                    <RankBadge label="捕球" rank={card.raw.fielding_rank} value={card.raw.fielding} />
                  </div>
                </div>

                <div className="rounded-xl border border-emerald-500/20 bg-emerald-950/20 p-4 text-xs text-slate-300">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-bold text-emerald-300">
                      シム補正プロフィール（準規定ベイジアン補正後）
                    </span>
                    <span className="tabular-nums text-emerald-200/80">
                      信頼度重み {Math.round(card.simProfile.regressionWeight * 100)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 tabular-nums">
                    <div>実打席: {card.raw.pa} PA</div>
                    <div>補正OPS+: {card.simProfile.adjOpsPlus.toFixed(1)}</div>
                    <div>三振率: {(card.simProfile.kRate * 100).toFixed(1)}%</div>
                    <div>四球率: {(card.simProfile.bbRate * 100).toFixed(1)}%</div>
                    <div>守備率(FPCT): {card.raw.fpct.toFixed(3)}</div>
                    <div>守備範囲(RRF): {card.raw.rrf.toFixed(1)}</div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <StatBox label="FIP-" value={card.raw.fip_minus.toFixed(1)} accent="sky" />
                  <StatBox label="K-BB%+" value={card.derivedKbbPctPlus.toFixed(1)} accent="amber" />
                  <StatBox label="K-BB%" value={`${card.raw.k_bb_pct.toFixed(1)}%`} />
                  <StatBox label="防御率" value={card.raw.era.toFixed(2)} />
                  <StatBox label="FIP" value={card.raw.fip.toFixed(2)} />
                  <StatBox label="投球回" value={`${card.raw.ip.toFixed(1)}`} />
                  <StatBox label="勝敗" value={`${card.raw.w}勝${card.raw.l}敗`} />
                  <StatBox label="S / H" value={`${card.raw.sv} / ${card.raw.hld}`} />
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                  <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
                    パワプロ風査定
                  </h2>
                  <div className="flex flex-wrap gap-3">
                    <RankBadge label="球威" rank={card.raw.stuff_rank} value={card.raw.stuff} />
                    <RankBadge label="制球" rank={card.raw.control_rank} value={card.raw.control} />
                    <RankBadge label="スタミナ" rank={card.raw.stamina_rank} value={card.raw.stamina} />
                  </div>
                </div>

                <div className="rounded-xl border border-sky-500/20 bg-sky-950/20 p-4 text-xs text-slate-300">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-bold text-sky-300">
                      シム補正プロフィール（準規定ベイジアン補正後）
                    </span>
                    <span className="tabular-nums text-sky-200/80">
                      信頼度重み {Math.round(card.simProfile.regressionWeight * 100)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 tabular-nums">
                    <div>登板/先発: {card.raw.g}/{card.raw.gs}</div>
                    <div>補正FIP-: {card.simProfile.adjFipMinus.toFixed(1)}</div>
                    <div>
                      先発目安:{' '}
                      {card.naturalRole === 'SP'
                        ? `${(card.simProfile.targetOuts / 3).toFixed(1)}回`
                        : 'リリーフ1回'}
                    </div>
                    <div>奪三振: {card.raw.so}</div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 border-t border-slate-800 bg-slate-900/90 p-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:bg-slate-700"
            >
              閉じる
            </button>
            {actionLabel && onAction && (
              <button
                type="button"
                disabled={actionDisabled}
                onClick={() => {
                  onAction(card);
                  onClose();
                }}
                className="rounded-lg bg-emerald-500 px-5 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {actionLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

function StatBox({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: 'emerald' | 'sky' | 'amber';
}) {
  const textColor =
    accent === 'emerald'
      ? 'text-emerald-400'
      : accent === 'sky'
        ? 'text-sky-400'
        : accent === 'amber'
          ? 'text-amber-400'
          : 'text-white';
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
      <div className="text-[10px] font-semibold text-slate-400">{label}</div>
      <div className={`text-lg font-black tabular-nums ${textColor}`}>{value}</div>
    </div>
  );
}
