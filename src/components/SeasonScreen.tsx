import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Calendar,
  FastForward,
  Flame,
  Play,
  SkipForward,
  Trophy,
  Users,
} from 'lucide-react';
import type { SeasonState, TeamRoster, TitleEntry } from '../types/game';
import type { RosterSlotKey } from '../types/player';
import { getLeaderboards, getStandings } from '../engine/simEngine';
import { isDeadlineOpen } from '../engine/transactionEngine';
import { PosBadge, RankBadge, formatAvg, formatIp } from './ui/RankBadge';
import { SeasonFrontOffice } from './SeasonFrontOffice';
import { ForeignDraftPanel } from './ForeignDraftPanel';

interface SeasonScreenProps {
  season: SeasonState;
  remoteConnectedTeamIds?: Set<string>;
  hostOverrideTeamIds?: Set<string>;
  onToggleHostOverride?: (teamId: string) => void;
  onAdvanceDays: (days: number) => void;
  onOpenAwards: () => void;
  onExecuteTrade: (
    teamAId: string,
    slotA: RosterSlotKey,
    teamBId: string,
    slotB: RosterSlotKey,
  ) => { ok: boolean; error?: string };
  onUpdateRoster: (updated: TeamRoster) => void;
  onPickForeignDraft: (
    teamId: string,
    cardId: string,
    replaceSlot: RosterSlotKey,
  ) => void;
  onCpuForeignDraftStep: () => void;
  onAutoCompleteForeignDraft: () => void;
}

export function SeasonScreen({
  season,
  remoteConnectedTeamIds,
  hostOverrideTeamIds,
  onToggleHostOverride,
  onAdvanceDays,
  onOpenAwards,
  onExecuteTrade,
  onUpdateRoster,
  onPickForeignDraft,
  onCpuForeignDraftStep,
  onAutoCompleteForeignDraft,
}: SeasonScreenProps) {
  const [tab, setTab] = useState<'standings' | 'teams' | 'titles' | 'front'>('standings');
  const [selectedTeamId, setSelectedTeamId] = useState<string>(
    season.teams[0]?.teamId ?? '',
  );
  const deadlineOpen = isDeadlineOpen(season);
  const foreignDraftActive = Boolean(season.activeForeignDraft);

  const standings = useMemo(() => getStandings(season), [season]);
  const leaderboards = useMemo(() => getLeaderboards(season), [season]);

  const teamBatters = useMemo(
    () =>
      Object.values(season.batterStats)
        .filter((b) => b.teamId === selectedTeamId)
        .sort((a, b) => b.ops - a.ops),
    [season, selectedTeamId],
  );
  const teamPitchers = useMemo(
    () =>
      Object.values(season.pitcherStats)
        .filter((p) => p.teamId === selectedTeamId)
        .sort((a, b) => b.outs - a.outs),
    [season, selectedTeamId],
  );

  const currentGamesPlayed = standings[0]?.g ?? 0;
  const pct = Math.min(
    100,
    Math.round((season.nextDayIndex / Math.max(1, season.totalDays)) * 100),
  );
  const latestGames = useMemo(
    () => [...season.games].reverse().slice(0, 18),
    [season.games],
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      {/* Scoreboard Control Header */}
      <header className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-5 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold tracking-widest text-emerald-400">
              <Calendar className="h-3.5 w-3.5" />
              PENNANT RACE
            </div>
            <h1 className="text-2xl font-black text-white">
              {season.isComplete
                ? '143試合ペナントレース終了！'
                : `シーズン進行中（消化 ${currentGamesPlayed} / 143 試合）`}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!season.isComplete ? (
              <>
                <button
                  type="button"
                  disabled={foreignDraftActive}
                  onClick={() => onAdvanceDays(1)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5 fill-current text-emerald-400" />
                  1試合進む
                </button>
                <button
                  type="button"
                  disabled={foreignDraftActive}
                  onClick={() => onAdvanceDays(6)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  1週間 (6試合)
                </button>
                <button
                  type="button"
                  disabled={foreignDraftActive}
                  onClick={() => onAdvanceDays(24)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-bold text-amber-300 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  1ヶ月 (24試合)
                </button>
                <button
                  type="button"
                  disabled={foreignDraftActive}
                  onClick={() => onAdvanceDays(season.totalDays)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-4 py-2 text-xs font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:from-emerald-400 hover:to-teal-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FastForward className="h-3.5 w-3.5" />
                  次イベント/終了まで一括
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenAwards}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-300 px-5 py-2.5 text-sm font-black text-slate-950 shadow-lg shadow-amber-500/25 transition hover:from-amber-300 hover:to-yellow-200"
              >
                <Trophy className="h-4 w-4" />
                表彰式・最終結果を見る
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1">
          <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-300 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
            {season.foreignDraftCheckpoints.map((cp) => (
              <div
                key={cp}
                className="absolute inset-y-0 w-1 bg-fuchsia-400/90"
                style={{ left: `${Math.round((cp / Math.max(1, season.totalDays)) * 100)}%` }}
                title={`助っ人外国人ドラフト (Day ${cp})`}
              />
            ))}
          </div>
          <div className="flex justify-between text-[10px] font-bold tabular-nums text-slate-400">
            <span>開幕</span>
            <span className={deadlineOpen ? 'text-fuchsia-300' : 'text-slate-500'}>
              {season.foreignDraftCheckpoints.length > 0
                ? `助っ人ドラフト: ${season.foreignDraftCheckpoints.map((c) => `D${c}`).join('・')} / 期限D${season.tradeDeadlineDay}`
                : deadlineOpen
                  ? `補強期限 Day ${season.tradeDeadlineDay}`
                  : '補強期限終了'}
            </span>
            <span>{pct}% 消化</span>
          </div>
        </div>
      </header>

      {/* Forced Mid-Season Foreign Player Draft Event */}
      {season.activeForeignDraft && (
        <ForeignDraftPanel
          season={season}
          event={season.activeForeignDraft}
          remoteConnectedTeamIds={remoteConnectedTeamIds}
          hostOverrideTeamIds={hostOverrideTeamIds}
          onToggleHostOverride={onToggleHostOverride}
          onPickPlayer={onPickForeignDraft}
          onCpuStep={onCpuForeignDraftStep}
          onAutoComplete={onAutoCompleteForeignDraft}
        />
      )}

      {/* Tabs */}
      <nav className="flex flex-wrap gap-2" aria-label="シーズン情報切替">
        <TabButton
          active={tab === 'standings'}
          onClick={() => setTab('standings')}
          icon={<Trophy className="h-4 w-4" />}
          label="順位表・ハイライト"
        />
        <TabButton
          active={tab === 'teams'}
          onClick={() => setTab('teams')}
          icon={<Users className="h-4 w-4" />}
          label="チーム個人成績"
        />
        <TabButton
          active={tab === 'titles'}
          onClick={() => setTab('titles')}
          icon={<Award className="h-4 w-4" />}
          label="個人タイトル争い"
        />
        <TabButton
          active={tab === 'front'}
          onClick={() => setTab('front')}
          icon={<ArrowLeftRight className="h-4 w-4" />}
          label={deadlineOpen ? '補強・トレード (受付中)' : 'オーダー調整'}
        />
      </nav>

      {tab === 'front' && (
        <SeasonFrontOffice
          season={season}
          onExecuteTrade={onExecuteTrade}
          onUpdateRoster={onUpdateRoster}
        />
      )}

      {/* Tab Content */}
      {tab === 'standings' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-8">
            <div
              tabIndex={0}
              role="region"
              aria-label="ペナント順位表"
              className="table-scroll rounded-2xl border border-slate-800 bg-slate-900/85"
            >
              <table className="w-full min-w-[38rem] border-separate border-spacing-0 text-left text-xs">
                <thead className="bg-slate-950/95 text-[11px] font-bold text-slate-400">
                  <tr>
                    <th scope="col" className="border-b border-slate-800 px-3 py-3">順位</th>
                    <th scope="col" className="border-b border-slate-800 px-3 py-3">球団</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">試</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">勝</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">敗</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">分</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">勝率</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">差</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">得点</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">失点</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">打率</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">防率</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-center">守備</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-3 text-right">失策</th>
                    <th scope="col" className="border-b border-slate-800 px-3 py-3 text-center">直近</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 tabular-nums">
                  {standings.map((row, idx) => (
                    <tr
                      key={row.teamId}
                      className={idx === 0 ? 'bg-amber-500/5' : 'hover:bg-slate-800/50'}
                    >
                      <td className="px-3 py-3 font-black">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-md ${
                            idx === 0
                              ? 'bg-amber-400 text-slate-950'
                              : idx === 1
                                ? 'bg-slate-300 text-slate-950'
                                : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {idx + 1}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-bold text-white">
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: row.accentColor }}
                          />
                          {row.teamName}
                          {!row.isHuman && (
                            <span className="rounded bg-slate-800 px-1 text-[9px] text-slate-400">
                              CPU
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-right text-slate-300">{row.g}</td>
                      <td className="px-2 py-3 text-right font-bold text-emerald-400">{row.w}</td>
                      <td className="px-2 py-3 text-right font-bold text-rose-400">{row.l}</td>
                      <td className="px-2 py-3 text-right text-slate-400">{row.t}</td>
                      <td className="px-2 py-3 text-right font-black text-white">
                        {formatAvg(row.winPct)}
                      </td>
                      <td className="px-2 py-3 text-right text-slate-300">
                        {idx === 0 ? '-' : row.gb.toFixed(1)}
                      </td>
                      <td className="px-2 py-3 text-right text-slate-300">{row.rs}</td>
                      <td className="px-2 py-3 text-right text-slate-300">{row.ra}</td>
                      <td className="px-2 py-3 text-right text-amber-300">{formatAvg(row.avg)}</td>
                      <td className="px-2 py-3 text-right text-sky-300">{row.era.toFixed(2)}</td>
                      <td className="px-2 py-3 text-center">
                        <RankBadge compact rank={row.defenseRank} value={row.defenseScore} />
                      </td>
                      <td className="px-2 py-3 text-right text-rose-300/80">{row.errors}</td>
                      <td className="px-3 py-3">
                        <div className="flex justify-center gap-0.5">
                          {row.last10.slice(-5).map((res, i) => (
                            <span
                              key={i}
                              className={`inline-block h-2 w-2 rounded-full ${
                                res === 'W'
                                  ? 'bg-emerald-400'
                                  : res === 'L'
                                    ? 'bg-rose-500'
                                    : 'bg-slate-500'
                              }`}
                              title={res}
                            />
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Latest Game Scores */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
              <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
                直近の試合結果
              </h2>
              {latestGames.length === 0 ? (
                <p className="text-xs text-slate-500">まだ試合が行われていません。上のボタンで進行してください。</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {latestGames.map((g) => (
                    <div
                      key={g.gameNumber}
                      className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-[10px] text-slate-500">Day {g.day}</span>
                        <span className="tabular-nums text-white">
                          <span className={g.awayScore > g.homeScore ? 'text-emerald-300' : 'text-slate-300'}>
                            {g.awayTeamName} {g.awayScore}
                          </span>
                          <span className="mx-1.5 text-slate-600">-</span>
                          <span className={g.homeScore > g.awayScore ? 'text-emerald-300' : 'text-slate-300'}>
                            {g.homeScore} {g.homeTeamName}
                          </span>
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {g.innings > 9 ? `延長${g.innings}回` : '9回'}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-[10px] text-slate-400">
                        {g.winPitcherName ? `勝:${g.winPitcherName}` : '引分'}
                        {g.lossPitcherName ? ` / 敗:${g.lossPitcherName}` : ''}
                        {g.savePitcherName ? ` / S:${g.savePitcherName}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Highlight Feed */}
          <aside className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 lg:col-span-4">
            <h2 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
              <Flame className="h-4 w-4" />
              ハイライト速報
            </h2>
            <div className="max-h-[30rem] space-y-2 overflow-y-auto pr-1">
              {season.recentHighlights.length === 0 ? (
                <p className="text-xs text-slate-500">
                  サヨナラ弾・完封・延長熱闘などの名場面がここに記録されます。
                </p>
              ) : (
                season.recentHighlights.map((h, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-200"
                  >
                    <span className="mr-2 font-mono text-[10px] font-bold text-amber-400">
                      D{h.day}
                    </span>
                    {h.text}
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}

      {tab === 'teams' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {season.teams.map((t) => (
              <button
                key={t.teamId}
                type="button"
                onClick={() => setSelectedTeamId(t.teamId)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  selectedTeamId === t.teamId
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

          <section className="space-y-2">
            <h2 className="text-sm font-bold text-emerald-300">野手成績</h2>
            <div className="table-scroll rounded-2xl border border-slate-800 bg-slate-900/80">
              <table className="w-full min-w-[42rem] border-separate border-spacing-0 text-left text-xs tabular-nums">
                <thead className="bg-slate-950 text-[11px] text-slate-400">
                  <tr>
                    <th scope="col" className="border-b border-slate-800 px-3 py-2.5">選手</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5">守</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">打席</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">打率</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">安打</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">本塁打</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">打点</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">盗塁</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">四球</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">三振</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">好守</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">失策</th>
                    <th scope="col" className="border-b border-slate-800 px-3 py-2.5 text-right">OPS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {teamBatters.map((b) => (
                    <tr key={b.cardId} className="hover:bg-slate-800/50">
                      <td className="px-3 py-2 font-bold text-white">
                        {b.playerName}
                        <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                          {b.year} {b.origTeam}
                        </span>
                      </td>
                      <td className="px-2 py-2"><PosBadge pos={b.primaryPos} /></td>
                      <td className="px-2 py-2 text-right text-slate-300">{b.pa}</td>
                      <td className="px-2 py-2 text-right font-bold text-white">{formatAvg(b.avg)}</td>
                      <td className="px-2 py-2 text-right text-slate-300">{b.h}</td>
                      <td className="px-2 py-2 text-right font-bold text-amber-300">{b.hr}</td>
                      <td className="px-2 py-2 text-right text-slate-200">{b.rbi}</td>
                      <td className="px-2 py-2 text-right text-emerald-300">{b.sb}</td>
                      <td className="px-2 py-2 text-right text-slate-400">{b.bb}</td>
                      <td className="px-2 py-2 text-right text-slate-400">{b.so}</td>
                      <td className="px-2 py-2 text-right font-bold text-teal-300">{b.savedHits}</td>
                      <td className="px-2 py-2 text-right text-rose-300/80">{b.e}</td>
                      <td className="px-3 py-2 text-right font-black text-emerald-300">{b.ops.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-bold text-sky-300">投手成績</h2>
            <div className="table-scroll rounded-2xl border border-slate-800 bg-slate-900/80">
              <table className="w-full min-w-[42rem] border-separate border-spacing-0 text-left text-xs tabular-nums">
                <thead className="bg-slate-950 text-[11px] text-slate-400">
                  <tr>
                    <th scope="col" className="border-b border-slate-800 px-3 py-2.5">選手</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5">役</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">登板</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">勝</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">敗</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">S</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">H</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">回</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">奪三振</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">被HR</th>
                    <th scope="col" className="border-b border-slate-800 px-2 py-2.5 text-right">WHIP</th>
                    <th scope="col" className="border-b border-slate-800 px-3 py-2.5 text-right">防御率</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {teamPitchers.map((p) => (
                    <tr key={p.cardId} className="hover:bg-slate-800/50">
                      <td className="px-3 py-2 font-bold text-white">
                        {p.playerName}
                        <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                          {p.year} {p.origTeam}
                        </span>
                      </td>
                      <td className="px-2 py-2"><PosBadge pos={p.role} /></td>
                      <td className="px-2 py-2 text-right text-slate-300">{p.g}</td>
                      <td className="px-2 py-2 text-right font-bold text-emerald-400">{p.w}</td>
                      <td className="px-2 py-2 text-right font-bold text-rose-400">{p.l}</td>
                      <td className="px-2 py-2 text-right font-bold text-fuchsia-300">{p.sv}</td>
                      <td className="px-2 py-2 text-right text-cyan-300">{p.hld}</td>
                      <td className="px-2 py-2 text-right text-slate-300">{formatIp(p.ip)}</td>
                      <td className="px-2 py-2 text-right text-amber-300">{p.so}</td>
                      <td className="px-2 py-2 text-right text-slate-400">{p.hr}</td>
                      <td className="px-2 py-2 text-right text-slate-300">{p.whip.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right font-black text-sky-300">{p.era.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === 'titles' && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            <LeaderCard title="首位打者（打率）" entries={leaderboards.avg} accent="emerald" />
            <LeaderCard title="本塁打王" entries={leaderboards.hr} accent="amber" />
            <LeaderCard title="打点王" entries={leaderboards.rbi} accent="amber" />
            <LeaderCard title="盗塁王" entries={leaderboards.sb} accent="emerald" />
            <LeaderCard title="最高OPS" entries={leaderboards.ops} accent="emerald" />
            <LeaderCard title="最優秀防御率" entries={leaderboards.era} accent="sky" />
            <LeaderCard title="最多勝利" entries={leaderboards.w} accent="sky" />
            <LeaderCard title="最多奪三振" entries={leaderboards.so} accent="sky" />
            <LeaderCard title="最多セーブ" entries={leaderboards.sv} accent="fuchsia" />
            <LeaderCard title="最優秀中継ぎ（ホールド）" entries={leaderboards.hld} accent="fuchsia" />
          </div>
        </div>
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-bold transition ${
        active
          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function LeaderCard({
  title,
  entries,
  accent,
}: {
  title: string;
  entries: TitleEntry[];
  accent: 'emerald' | 'amber' | 'sky' | 'fuchsia';
}) {
  const valueColor =
    accent === 'emerald'
      ? 'text-emerald-300'
      : accent === 'amber'
        ? 'text-amber-300'
        : accent === 'sky'
          ? 'text-sky-300'
          : 'text-fuchsia-300';

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
      <h3 className="mb-2.5 text-xs font-black text-slate-200">{title}</h3>
      <ol className="space-y-1.5 text-xs">
        {entries.map((e) => (
          <li
            key={e.cardId}
            className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 ${
              e.rank === 1 ? 'bg-slate-800/90' : 'bg-slate-950/50'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`w-4 shrink-0 text-center text-[11px] font-black tabular-nums ${
                  e.rank === 1 ? 'text-amber-400' : 'text-slate-500'
                }`}
              >
                {e.rank}
              </span>
              <div className="min-w-0">
                <div className="truncate font-bold text-white">
                  {e.playerName}
                  <span className="ml-1 text-[10px] font-normal text-slate-400">
                    ({e.year})
                  </span>
                </div>
                <div className="truncate text-[10px] text-slate-400">
                  {e.teamName} ・ {e.subText}
                </div>
              </div>
            </div>
            <span className={`shrink-0 font-black tabular-nums ${valueColor}`}>
              {e.displayValue}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
