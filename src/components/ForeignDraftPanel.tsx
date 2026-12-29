import { useEffect, useState } from 'react';
import { FastForward, Globe, Sparkles } from 'lucide-react';
import type { ForeignDraftEvent, SeasonState } from '../types/game';
import {
  SLOT_LABEL,
  type PlayerCard,
  type RosterSlotKey,
} from '../types/player';
import { getReplaceableSlotsForCard } from '../engine/transactionEngine';
import { PosBadge, RankBadge, TierBadge, formatAvg } from './ui/RankBadge';
import { PlayerCardModal } from './ui/PlayerCardModal';

interface ForeignDraftPanelProps {
  season: SeasonState;
  event: ForeignDraftEvent;
  remoteConnectedTeamIds?: Set<string>;
  hostOverrideTeamIds?: Set<string>;
  onToggleHostOverride?: (teamId: string) => void;
  onPickPlayer: (teamId: string, cardId: string, replaceSlot: RosterSlotKey) => void;
  onCpuStep: () => void;
  onAutoComplete: () => void;
}

export function ForeignDraftPanel({
  season,
  event,
  remoteConnectedTeamIds,
  hostOverrideTeamIds,
  onToggleHostOverride,
  onPickPlayer,
  onCpuStep,
  onAutoComplete,
}: ForeignDraftPanelProps) {
  const [selectedCard, setSelectedCard] = useState<PlayerCard | null>(null);
  const [inspectedCard, setInspectedCard] = useState<PlayerCard | null>(null);

  const activeTeamId = event.orderTeamIds[event.currentIndex];
  const activeTeam = season.teams.find((t) => t.teamId === activeTeamId);
  const isCpu = Boolean(activeTeam && !activeTeam.isHuman);
  const isRemote = Boolean(
    activeTeamId &&
      remoteConnectedTeamIds?.has(activeTeamId) &&
      !hostOverrideTeamIds?.has(activeTeamId),
  );

  // Reset selected card when turn changes
  useEffect(() => {
    setSelectedCard(null);
  }, [event.currentIndex, event.eventNumber]);

  // Auto-advance CPU turns smoothly
  useEffect(() => {
    if (isCpu && activeTeamId) {
      const timer = window.setTimeout(() => {
        onCpuStep();
      }, 420);
      return () => window.clearTimeout(timer);
    }
  }, [isCpu, activeTeamId, event.currentIndex, onCpuStep]);

  return (
    <section className="space-y-4 rounded-3xl border-2 border-fuchsia-500/60 bg-gradient-to-br from-fuchsia-950/50 via-slate-900 to-slate-950 p-5 shadow-2xl shadow-fuchsia-950/40">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-fuchsia-400/50 bg-fuchsia-500/20 px-3 py-0.5 text-[11px] font-black tracking-wider text-fuchsia-200">
            <Globe className="h-3.5 w-3.5" />
            強制イベント・逆ウェーバー順（最下位から指名）
          </div>
          <h2 className="text-xl font-black text-white sm:text-2xl">
            {event.title}
          </h2>
          <p className="text-xs text-slate-300">
            全球団が必ず1人ずつ助っ人外国人選手を獲得し、既存選手と入替えます。完了するとペナントが再開します！
          </p>
        </div>

        <button
          type="button"
          onClick={onAutoComplete}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
        >
          <FastForward className="h-3.5 w-3.5" />
          残りを自動選択
        </button>
      </div>

      {/* Live Pick Order Strip */}
      <div className="flex flex-wrap gap-2">
        {event.orderTeamIds.map((tid, idx) => {
          const t = season.teams.find((x) => x.teamId === tid);
          const pick = event.picks.find((p) => p.teamId === tid);
          const isCurrent = idx === event.currentIndex;
          const rankFromBottom = season.teams.length - idx;
          return (
            <div
              key={tid}
              className={`rounded-xl border px-3 py-1.5 text-xs transition ${
                isCurrent
                  ? 'border-amber-400 bg-amber-400/20 text-white shadow-md'
                  : pick
                    ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-200'
                    : 'border-slate-800 bg-slate-950/60 text-slate-400'
              }`}
            >
              <span className="mr-1.5 text-[10px] font-black opacity-75">
                {rankFromBottom}位
              </span>
              <span className="font-bold">{t?.teamName}</span>
              {isCurrent && (
                <span className="ml-1.5 rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-slate-950">
                  指名中
                </span>
              )}
              {pick && (
                <span className="ml-1.5 text-[10px] text-emerald-300">
                  → {pick.card.name}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Remote Phone Waiting or Candidate Grid */}
      {isRemote && activeTeam ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-sky-500/40 bg-slate-900/90 p-8 text-center">
          <div className="text-3xl">📱</div>
          <div className="text-lg font-black text-white">
            「{activeTeam.teamName}」（スマホ）が助っ人を選択中...
          </div>
          <p className="text-xs text-slate-400">
            スマホ画面から選手と入替枠を選ぶと、自動で次の球団へ進みます。
          </p>
          {onToggleHostOverride && activeTeamId && (
            <button
              type="button"
              onClick={() => onToggleHostOverride(activeTeamId)}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-300 hover:bg-slate-700 hover:text-white"
            >
              親PCで代理選択する
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {activeTeam && (
            <div className="flex items-center gap-2 text-sm font-black text-amber-300">
              <Sparkles className="h-4 w-4" />
              {activeTeam.teamName} の指名ターン
              {isCpu && <span className="text-xs font-normal text-slate-400">（CPU選択中...）</span>}
            </div>
          )}

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {event.pool.map((card) => {
              const replaceable = activeTeam
                ? getReplaceableSlotsForCard(activeTeam, card)
                : [];
              const isSelected = selectedCard?.id === card.id;
              return (
                <div
                  key={card.id}
                  className={`flex flex-col justify-between gap-2.5 rounded-2xl border p-3.5 transition ${
                    isSelected
                      ? 'border-amber-400 bg-amber-950/30'
                      : 'border-slate-800 bg-slate-950/80 hover:border-fuchsia-500/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setInspectedCard(card)}
                    className="space-y-1.5 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <TierBadge tier={card.tier} />
                      <PosBadge
                        pos={card.kind === 'batter' ? card.primaryPos : card.naturalRole}
                      />
                      <span className="text-[10px] tabular-nums text-slate-400">
                        {card.year} {card.team}
                      </span>
                    </div>
                    <div className="text-base font-black text-white">{card.name}</div>
                    {card.kind === 'batter' ? (
                      <>
                        <div className="text-xs font-bold tabular-nums text-amber-300">
                          OPS+ {card.raw.ops_plus.toFixed(1)} ・ {formatAvg(card.raw.avg)}{' '}
                          {card.raw.hr}HR
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <RankBadge compact label="ミ" rank={card.raw.meet_rank} value={card.raw.meet} />
                          <RankBadge compact label="パ" rank={card.raw.power_rank} value={card.raw.power} />
                          <RankBadge compact label="守" rank={card.raw.defense_rank} value={card.raw.defense} />
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-xs font-bold tabular-nums text-sky-300">
                          FIP- {card.raw.fip_minus.toFixed(1)} ・ 防{card.raw.era.toFixed(2)} (
                          {card.raw.ip.toFixed(0)}回)
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <RankBadge compact label="球" rank={card.raw.stuff_rank} value={card.raw.stuff} />
                          <RankBadge compact label="制" rank={card.raw.control_rank} value={card.raw.control} />
                          <RankBadge compact label="ス" rank={card.raw.stamina_rank} value={card.raw.stamina} />
                        </div>
                      </>
                    )}
                  </button>

                  {isSelected && activeTeam ? (
                    <div className="space-y-1 rounded-xl border border-amber-400/40 bg-slate-900 p-2">
                      <div className="text-[10px] font-bold text-amber-300">
                        入替する既存選手を選択:
                      </div>
                      {replaceable.map((slot) => {
                        const oldCard = activeTeam.slots[slot];
                        const diff = Math.round(
                          card.overallScore - (oldCard?.overallScore ?? 0),
                        );
                        return (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => onPickPlayer(activeTeam.teamId, card.id, slot)}
                            className="flex w-full items-center justify-between rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[11px] hover:border-amber-400 hover:bg-amber-500/15"
                          >
                            <span className="truncate font-bold text-white">
                              {SLOT_LABEL[slot]}: {oldCard?.name}
                            </span>
                            <span
                              className={`ml-1 shrink-0 font-black tabular-nums ${
                                diff >= 0 ? 'text-emerald-300' : 'text-rose-300'
                              }`}
                            >
                              {diff >= 0 ? `+${diff}` : diff}
                            </span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setSelectedCard(null)}
                        className="w-full pt-0.5 text-[10px] text-slate-400 hover:text-white"
                      >
                        キャンセル
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isCpu || replaceable.length === 0}
                      onClick={() => setSelectedCard(card)}
                      className="w-full rounded-xl bg-fuchsia-500 py-2 text-xs font-black text-white transition hover:bg-fuchsia-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      {replaceable.length === 0 ? '対象枠なし' : 'この助っ人を獲得'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <PlayerCardModal
        card={inspectedCard}
        onClose={() => setInspectedCard(null)}
      />
    </section>
  );
}
