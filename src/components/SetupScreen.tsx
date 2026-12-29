import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Dices,
  History,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import type { GameConfig, PoolFilterConfig, SeasonRecord, TeamSetup } from '../types/game';
import type { PlayerCard } from '../types/player';
import {
  ALL_EXACT_TEAMS,
  FRANCHISE_BY_ID,
  FRANCHISE_LINEAGES,
  REGIONAL_PRESETS,
  formatFilterSummary,
  generateRandomTopic,
  getEraPresets,
  getSingleYearShortcuts,
} from '../data/teams';
import { evaluatePoolAvailability } from '../engine/poolGenerator';
import type { HostStatus } from '../remote/peerHost';
import { HostRoomPanel } from './remote/HostRoomPanel';

interface SetupScreenProps {
  allCards: PlayerCard[];
  rawCounts: { batters: number; pitchers: number };
  dataSource: 'cache' | 'network' | 'local';
  yearRange: { min: number; max: number };
  availableTeams: string[];
  dataUpdatedAt: string | null;
  wasUpdatedFromServer: boolean;
  config: GameConfig;
  hallOfFame: SeasonRecord[];
  remoteRoomCode: string | null;
  remoteStatus: HostStatus;
  remoteError: string | null;
  connectedTeamMap: Record<string, { peerId: string; guestName?: string }>;
  onOpenRoom: () => void;
  onCloseRoom: () => void;
  onKickTeam: (teamId: string) => void;
  onEnterGuestMode: () => void;
  onChangeConfig: (next: GameConfig) => void;
  onStartDraft: () => void;
  onForceRefreshData: () => void;
  onClearHof: () => void;
}

export function SetupScreen({
  allCards,
  rawCounts,
  dataSource,
  yearRange,
  availableTeams,
  dataUpdatedAt,
  wasUpdatedFromServer,
  config,
  hallOfFame,
  remoteRoomCode,
  remoteStatus,
  remoteError,
  connectedTeamMap,
  onOpenRoom,
  onCloseRoom,
  onKickTeam,
  onEnterGuestMode,
  onChangeConfig,
  onStartDraft,
  onForceRefreshData,
  onClearHof,
}: SetupScreenProps) {
  const [lastTopicTitle, setLastTopicTitle] = useState<string | undefined>();
  const [topicBanner, setTopicBanner] = useState<{ title: string; description: string } | null>(null);
  const [showHof, setShowHof] = useState(false);
  const [dismissUpdateBanner, setDismissUpdateBanner] = useState(false);

  const eraPresets = useMemo(
    () => getEraPresets(yearRange.min, yearRange.max),
    [yearRange.min, yearRange.max],
  );
  const singleYearShortcuts = useMemo(
    () => getSingleYearShortcuts(yearRange.max),
    [yearRange.max],
  );
  const exactTeamOptions = useMemo(
    () =>
      [...new Set([...ALL_EXACT_TEAMS, ...availableTeams])].sort((a, b) =>
        a.localeCompare(b, 'ja'),
      ),
    [availableTeams],
  );

  const filter = config.filter;
  const activeTeams = config.teams.slice(0, config.leagueSize);

  const availability = useMemo(
    () => evaluatePoolAvailability(allCards, config),
    [allCards, config],
  );

  const updateFilter = (patch: Partial<PoolFilterConfig>) => {
    onChangeConfig({ ...config, filter: { ...filter, ...patch } });
  };

  const updateTeam = (index: number, patch: Partial<TeamSetup>) => {
    const nextTeams = config.teams.map((t, i) => (i === index ? { ...t, ...patch } : t));
    onChangeConfig({ ...config, teams: nextTeams });
  };

  const setHumanCount = (count: number) => {
    const nextLeagueSize = (
      count > config.leagueSize
        ? Math.min(6, count <= 4 ? 4 : 6)
        : config.leagueSize
    ) as GameConfig['leagueSize'];
    const nextTeams = config.teams.map((t, i) => ({
      ...t,
      isHuman: i < count,
      name:
        i < count && t.name.startsWith('CPU')
          ? `P${i + 1} チーム`
          : i >= count && /^P\d+/.test(t.name)
            ? `CPU ${FRANCHISE_BY_ID[t.assignedFranchiseId]?.shortName ?? i + 1}`
            : t.name,
    }));
    onChangeConfig({
      ...config,
      humanCount: count,
      leagueSize: nextLeagueSize,
      teams: nextTeams,
    });
  };

  const setLeagueSize = (size: GameConfig['leagueSize']) => {
    const clampedHuman = Math.min(config.humanCount, size);
    const nextTeams = config.teams.map((t, i) => ({
      ...t,
      isHuman: i < clampedHuman,
    }));
    onChangeConfig({
      ...config,
      leagueSize: size,
      humanCount: clampedHuman,
      teams: nextTeams,
    });
  };

  const toggleFranchise = (id: string) => {
    const exists = filter.selectedFranchises.includes(id);
    const next = exists
      ? filter.selectedFranchises.filter((x) => x !== id)
      : [...filter.selectedFranchises, id];
    updateFilter({ selectedFranchises: next, leagues: ['セ', 'パ'] });
  };

  const toggleExactTeam = (teamName: string) => {
    const exists = filter.selectedTeams.includes(teamName);
    const next = exists
      ? filter.selectedTeams.filter((x) => x !== teamName)
      : [...filter.selectedTeams, teamName];
    updateFilter({ selectedTeams: next, leagues: ['セ', 'パ'] });
  };

  const handleRandomTopic = () => {
    const topic = generateRandomTopic(yearRange.min, yearRange.max, lastTopicTitle);
    setLastTopicTitle(topic.title);
    setTopicBanner({ title: topic.title, description: topic.description });
    updateFilter(topic.patch);
  };

  const handleApplySuggestion = (
    id: 'allow_dup' | 'use_lineages' | 'relax_thresholds' | 'disable_qual_only' | 'merge_kintetsu',
  ) => {
    if (id === 'allow_dup') updateFilter({ noDuplicatePlayer: false });
    else if (id === 'use_lineages') updateFilter({ useLineages: true });
    else if (id === 'relax_thresholds') updateFilter({ relaxedThresholds: true });
    else if (id === 'disable_qual_only') updateFilter({ qualifiedOnly: false });
    else if (id === 'merge_kintetsu') updateFilter({ mergeKintetsu: true });
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Header Banner */}
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 backdrop-blur">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold tracking-widest text-emerald-400">
            <Sparkles className="h-3.5 w-3.5" />
            NPB HISTORICAL DRAFT &amp; PENNANT SIM
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
            年度別実在選手ドラフト＆高速ペナント
          </h1>
          <p className="text-xs text-slate-400">
            データ元: {yearRange.min}〜{yearRange.max}年 NPB実データ（野手 {rawCounts.batters.toLocaleString()}件・投手{' '}
            {rawCounts.pitchers.toLocaleString()}件 / 読込:{' '}
            {dataSource === 'cache' ? '最新キャッシュ' : dataSource === 'local' ? 'ローカル' : '最新取得'}
            {dataUpdatedAt && (
              <> / 元データ更新: {new Date(dataUpdatedAt).toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</>
            )}
            ）
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRandomTopic}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-2 text-xs font-bold text-amber-300 transition hover:bg-amber-500/25"
          >
            <Dices className="h-4 w-4" />
            お題ガチャ
          </button>
          <button
            type="button"
            onClick={() => setShowHof((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
          >
            <History className="h-4 w-4" />
            歴代記録 ({hallOfFame.length})
          </button>
          <button
            type="button"
            onClick={onForceRefreshData}
            title="JSONデータを最新に再取得"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-700 hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            更新
          </button>
        </div>
      </header>

      {wasUpdatedFromServer && !dismissUpdateBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-4 py-3 text-sm">
          <div className="flex items-center gap-2 text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span className="font-bold">
              元データの更新を検知し、最新データ（〜{yearRange.max}年）へ自動同期しました！
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDismissUpdateBanner(true)}
            className="text-xs text-emerald-300/80 hover:text-emerald-200"
          >
            閉じる
          </button>
        </div>
      )}

      {topicBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-950/30 px-4 py-3 text-sm">
          <div>
            <span className="mr-2 rounded bg-amber-400 px-2 py-0.5 text-[11px] font-black text-slate-950">
              お題
            </span>
            <span className="font-bold text-amber-200">{topicBanner.title}</span>
            <span className="ml-2 text-xs text-amber-100/80">{topicBanner.description}</span>
          </div>
          <button
            type="button"
            onClick={() => setTopicBanner(null)}
            className="text-xs text-amber-300/80 hover:text-amber-200"
          >
            閉じる
          </button>
        </div>
      )}

      {showHof && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-amber-300">
              <Trophy className="h-4 w-4" /> 歴代ペナント記録（LocalStorage保存）
            </h2>
            {hallOfFame.length > 0 && (
              <button
                type="button"
                onClick={onClearHof}
                className="text-xs text-rose-400 hover:text-rose-300"
              >
                履歴をクリア
              </button>
            )}
          </div>
          {hallOfFame.length === 0 ? (
            <p className="text-xs text-slate-400">まだ記録がありません。シーズンを完走すると保存されます。</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {hallOfFame.map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs"
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="font-bold text-white">{rec.championTeamName} 優勝</span>
                    <span className="tabular-nums text-emerald-400">{rec.championRecord}</span>
                  </div>
                  <div className="text-slate-400">{rec.filterSummary}</div>
                  <div className="mt-1 text-[11px] text-amber-300/90">{rec.mvpText}</div>
                  <div className="mt-1 text-[10px] text-slate-500">
                    {new Date(rec.savedAt).toLocaleString('ja-JP')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Players & Restrictions */}
        <div className="space-y-5 lg:col-span-8">
          {/* 1. Participants & League */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-white">
              <Users className="h-4 w-4 text-emerald-400" />
              参加プレイヤー・リーグ構成
            </h2>
            <div className="mb-4 flex flex-wrap gap-6">
              <div>
                <div className="mb-1.5 text-xs font-semibold text-slate-400">人間プレイヤー数</div>
                <div className="flex gap-1.5">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setHumanCount(n)}
                      className={`rounded-lg border px-3.5 py-1.5 text-xs font-bold transition ${
                        config.humanCount === n
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {n}人
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-semibold text-slate-400">リーグ球団数（不足分CPU）</div>
                <div className="flex gap-1.5">
                  {([2, 3, 4, 6] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={n < config.humanCount}
                      onClick={() => setLeagueSize(n)}
                      className={`rounded-lg border px-3.5 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-30 ${
                        config.leagueSize === n
                          ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                          : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {n}球団
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {activeTeams.map((team, idx) => (
                <div
                  key={team.id}
                  className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5"
                >
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: team.accentColor }}
                  />
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      team.isHuman
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-700 text-slate-300'
                    }`}
                  >
                    {team.isHuman ? `P${idx + 1}` : 'CPU'}
                  </span>
                  <input
                    type="text"
                    value={team.name}
                    aria-label={`チーム${idx + 1}の名前`}
                    onChange={(e) => updateTeam(idx, { name: e.target.value })}
                    className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white focus:border-emerald-500 focus:outline-none"
                  />
                  {filter.mode === 'per_team' && filter.useLineages && (
                    <select
                      value={team.assignedFranchiseId}
                      aria-label={`${team.name}の担当球団`}
                      onChange={(e) => updateTeam(idx, { assignedFranchiseId: e.target.value })}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-amber-300 focus:border-amber-400 focus:outline-none"
                    >
                      {FRANCHISE_LINEAGES.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* 2. Era & Team Restrictions */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                <Shield className="h-4 w-4 text-amber-400" />
                球団縛り・年代縛り
              </h2>
              <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950 p-1">
                <button
                  type="button"
                  onClick={() => updateFilter({ mode: 'shared' })}
                  className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                    filter.mode === 'shared'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  共通プール奪い合い
                </button>
                <button
                  type="button"
                  onClick={() => updateFilter({ mode: 'per_team' })}
                  className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                    filter.mode === 'per_team'
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  球団対抗モード
                </button>
              </div>
            </div>

            {/* Era Controls */}
            <div className="space-y-3 rounded-xl border border-slate-800/80 bg-slate-950/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-300">年代レンジ指定</span>
                <span className="rounded-lg bg-slate-800 px-2.5 py-0.5 text-xs font-black tabular-nums text-emerald-300">
                  {filter.yearStart === filter.yearEnd
                    ? `${filter.yearStart}年 単一年度`
                    : `${filter.yearStart}年 〜 ${filter.yearEnd}年`}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {eraPresets.map((p) => {
                  const active = filter.yearStart === p.start && filter.yearEnd === p.end;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => updateFilter({ yearStart: p.start, yearEnd: p.end })}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                        active
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span className="w-14 shrink-0 font-semibold text-slate-400">開始年</span>
                  <input
                    type="number"
                    min={yearRange.min}
                    max={yearRange.max}
                    value={filter.yearStart}
                    onChange={(e) => {
                      const val = Math.max(
                        yearRange.min,
                        Math.min(yearRange.max, Number(e.target.value) || yearRange.min),
                      );
                      updateFilter({
                        yearStart: val,
                        yearEnd: Math.max(val, filter.yearEnd),
                      });
                    }}
                    className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-bold tabular-nums text-white"
                  />
                  <input
                    type="range"
                    min={yearRange.min}
                    max={yearRange.max}
                    value={filter.yearStart}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      updateFilter({
                        yearStart: val,
                        yearEnd: Math.max(val, filter.yearEnd),
                      });
                    }}
                    className="flex-1 accent-emerald-500"
                  />
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span className="w-14 shrink-0 font-semibold text-slate-400">終了年</span>
                  <input
                    type="number"
                    min={yearRange.min}
                    max={yearRange.max}
                    value={filter.yearEnd}
                    onChange={(e) => {
                      const val = Math.max(
                        yearRange.min,
                        Math.min(yearRange.max, Number(e.target.value) || yearRange.max),
                      );
                      updateFilter({
                        yearEnd: val,
                        yearStart: Math.min(val, filter.yearStart),
                      });
                    }}
                    className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-bold tabular-nums text-white"
                  />
                  <input
                    type="range"
                    min={yearRange.min}
                    max={yearRange.max}
                    value={filter.yearEnd}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      updateFilter({
                        yearEnd: val,
                        yearStart: Math.min(val, filter.yearStart),
                      });
                    }}
                    className="flex-1 accent-emerald-500"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="mr-1 text-[11px] font-semibold text-slate-400">単一年度:</span>
                {singleYearShortcuts.map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => updateFilter({ yearStart: y, yearEnd: y })}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-bold tabular-nums transition ${
                      filter.yearStart === y && filter.yearEnd === y
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700/80 bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    {y}
                  </button>
                ))}
              </div>
            </div>

            {/* Team Restrictions (Shared Mode) */}
            {filter.mode === 'shared' ? (
              <div className="space-y-3 rounded-xl border border-slate-800/80 bg-slate-950/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-300">球団・地域縛り（未選択 = 全対象）</span>
                  <div className="flex items-center gap-2">
                    {(filter.selectedFranchises.length > 0 ||
                      filter.selectedTeams.length > 0 ||
                      filter.leagues.length === 1) && (
                      <button
                        type="button"
                        onClick={() =>
                          updateFilter({
                            leagues: ['セ', 'パ'],
                            selectedFranchises: [],
                            selectedTeams: [],
                          })
                        }
                        className="rounded-md border border-slate-700 px-2 py-0.5 text-[11px] font-bold text-slate-400 hover:border-slate-500 hover:text-white"
                      >
                        選択クリア
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        updateFilter({
                          useLineages: true,
                          selectedTeams: [],
                          leagues: ['セ', 'パ'],
                        })
                      }
                      className={`rounded-md border px-2.5 py-0.5 text-[11px] font-bold ${
                        filter.useLineages
                          ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                          : 'border-slate-700 text-slate-400'
                      }`}
                    >
                      12球団系譜
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateFilter({
                          useLineages: false,
                          selectedFranchises: [],
                          leagues: ['セ', 'パ'],
                        })
                      }
                      className={`rounded-md border px-2.5 py-0.5 text-[11px] font-bold ${
                        !filter.useLineages
                          ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                          : 'border-slate-700 text-slate-400'
                      }`}
                    >
                      厳密{exactTeamOptions.length}球団名
                    </button>
                  </div>
                </div>

                {/* Regional Presets */}
                <div className="flex flex-wrap gap-1.5">
                  {REGIONAL_PRESETS.map((rp) => (
                    <button
                      key={rp.id}
                      type="button"
                      onClick={() =>
                        updateFilter({
                          useLineages: true,
                          leagues: rp.leagues,
                          selectedFranchises: rp.franchiseIds,
                          selectedTeams: [],
                        })
                      }
                      className="rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition hover:border-emerald-500/60 hover:text-white"
                    >
                      {rp.label}
                    </button>
                  ))}
                  <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={filter.mergeKintetsu}
                      onChange={(e) => updateFilter({ mergeKintetsu: e.target.checked })}
                      className="accent-indigo-400"
                    />
                    近鉄をオリックスに含める
                  </label>
                </div>

                {filter.useLineages ? (
                  <div className="flex flex-wrap gap-1.5">
                    {FRANCHISE_LINEAGES.map((f) => {
                      const selected = filter.selectedFranchises.includes(f.id);
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => toggleFranchise(f.id)}
                          title={f.teams.join(' / ')}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                            selected
                              ? 'border-emerald-400 bg-emerald-500/20 text-white shadow-sm'
                              : 'border-slate-700/70 bg-slate-900/90 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: f.color }}
                          />
                          {f.name}
                          <span className="text-[10px] font-normal text-slate-400">
                            {f.league}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {exactTeamOptions.map((t) => {
                      const selected = filter.selectedTeams.includes(t);
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => toggleExactTeam(t)}
                          className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                            selected
                              ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                              : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-white'
                          }`}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs text-amber-100/90">
                <div className="font-bold text-amber-300">球団対抗モードが選択中です</div>
                <p className="mt-1 leading-relaxed text-amber-100/80">
                  上のチーム欄で各プレイヤー／CPUの担当球団を選択してください。各自の担当球団から候補プール（各{filter.perTeamPoolSize}名）が自動生成され、全員同時進行のウェーバードラフトで20名ロスターを組みます。
                </p>
                <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-amber-200">
                  <input
                    type="checkbox"
                    checked={filter.mergeKintetsu}
                    onChange={(e) => updateFilter({ mergeKintetsu: e.target.checked })}
                    className="accent-amber-400"
                  />
                  近鉄をオリックス系譜に含める
                </label>
              </div>
            )}

            {/* Rules Toggles */}
            <div className="grid gap-2.5 sm:grid-cols-2">
              <RuleToggle
                checked={filter.noDuplicatePlayer}
                onChange={(v) => updateFilter({ noDuplicatePlayer: v })}
                title="同一選手の別年度重複不可"
                description="OFFで別年度の同一選手を別カードとして解禁"
              />
              <RuleToggle
                checked={config.enableCompetitiveBids && filter.mode === 'shared'}
                disabled={filter.mode === 'per_team'}
                onChange={(v) => onChangeConfig({ ...config, enableCompetitiveBids: v })}
                title="1〜5巡目は秘密入札＆競合抽選"
                description="OFFで全20巡を蛇行ウェーバーで進行"
              />
              <RuleToggle
                checked={filter.qualifiedOnly}
                onChange={(v) => updateFilter({ qualifiedOnly: v })}
                title="規定到達者のみに限定"
                description="OFFで準規定の打者・リリーフも補正つき解禁"
              />
              <RuleToggle
                checked={filter.relaxedThresholds}
                onChange={(v) => updateFilter({ relaxedThresholds: v })}
                title="出場数の下限を緩和（単年・狭域向け）"
                description="打席40以上・投球回8以上まで候補に追加"
              />
            </div>
          </section>
        </div>

        {/* Right: Live Pool Availability & Start */}
        <aside className="space-y-4 lg:col-span-4">
          <div className="sticky top-4 space-y-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-xl">
            <div className="space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                現在の縛り設定
              </div>
              <div className="text-base font-black text-white">
                {formatFilterSummary(filter)}
              </div>
            </div>

            <div
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
                availability.overallStatus === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : availability.overallStatus === 'tight'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              }`}
            >
              {availability.overallStatus === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>
                {availability.overallStatus === 'ok'
                  ? `候補数 余裕あり（該当 ${availability.uniqueTotal.toLocaleString()}名）`
                  : availability.overallStatus === 'tight'
                    ? `一部ポジションがギリギリ（該当 ${availability.uniqueTotal.toLocaleString()}名）`
                    : `候補数が不足しています（緩和を推奨）`}
              </span>
            </div>

            {filter.mode === 'per_team' && availability.teamChecks ? (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-slate-400">各球団の候補チェック</div>
                {availability.teamChecks.map((tc) => (
                  <div
                    key={tc.teamId}
                    className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{tc.teamName}</span>
                      <span
                        className={`tabular-nums font-bold ${
                          tc.status === 'ok'
                            ? 'text-emerald-400'
                            : tc.status === 'tight'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }`}
                      >
                        {tc.uniqueTotal}名
                      </span>
                    </div>
                    {tc.shortages.length > 0 && (
                      <div className="mt-1 text-[10px] text-rose-300">
                        不足: {tc.shortages.join(', ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {availability.requirements.map((req) => (
                  <div
                    key={req.key}
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs ${
                      req.status === 'ok'
                        ? 'border-slate-800 bg-slate-950/60 text-slate-200'
                        : req.status === 'tight'
                          ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                          : 'border-rose-500/50 bg-rose-950/40 text-rose-200'
                    }`}
                  >
                    <span className="font-semibold">{req.label}</span>
                    <span className="tabular-nums font-bold">
                      {req.available}
                      <span className="text-[10px] font-normal text-slate-400">
                        /{req.needed}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}

            {availability.suggestions.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-amber-500/30 bg-slate-950/70 p-3">
                <div className="text-[11px] font-bold text-amber-300">ワンクリック緩和</div>
                {availability.suggestions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleApplySuggestion(s.id)}
                    className="block w-full rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-left text-[11px] font-bold text-amber-200 transition hover:bg-amber-500/20"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={onStartDraft}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 py-3.5 text-base font-black text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:from-emerald-400 hover:to-teal-300"
            >
              <Play className="h-5 w-5 fill-current" />
              ドラフト会議を開始
            </button>
            <p className="text-center text-[11px] text-slate-400">
              {config.leagueSize}球団 × 各20名（野手9・先発6・中継ぎ4・抑え1）
            </p>
          </div>

          <HostRoomPanel
            roomCode={remoteRoomCode}
            status={remoteStatus}
            error={remoteError}
            teams={activeTeams}
            connectedTeamMap={connectedTeamMap}
            onOpenRoom={onOpenRoom}
            onCloseRoom={onCloseRoom}
            onKickTeam={onKickTeam}
            onEnterGuestMode={onEnterGuestMode}
          />
        </aside>
      </div>
    </div>
  );
}

function RuleToggle({
  checked,
  onChange,
  title,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (val: boolean) => void;
  title: string;
  description: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
        disabled
          ? 'cursor-not-allowed border-slate-800/60 bg-slate-950/30 opacity-45'
          : checked
            ? 'border-emerald-500/40 bg-emerald-500/10'
            : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-emerald-500"
      />
      <span>
        <span className="block text-xs font-bold text-white">{title}</span>
        <span className="block text-[10px] text-slate-400">{description}</span>
      </span>
    </label>
  );
}
