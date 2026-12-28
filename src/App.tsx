import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import type {
  CpuPersonality,
  DraftState,
  GameConfig,
  SeasonRecord,
  SeasonState,
  TeamRoster,
} from './types/game';
import { loadNpbDataset, type LoadedDataset } from './data/loader';
import {
  clearHallOfFame,
  loadHallOfFame,
  loadLastFilter,
  loadLastKnownMaxYear,
  saveHallOfFameEntry,
  saveLastFilter,
  saveLastKnownMaxYear,
} from './data/storage';
import {
  FRANCHISE_BY_ID,
  TEAM_ACCENT_COLORS,
  formatFilterSummary,
} from './data/teams';
import {
  autoCompleteDraft,
  continueAfterBidReveal,
  createDraftState,
  rerollDraftPool,
  runCpuWaiverStep,
  submitSecretBid,
  submitWaiverPick,
} from './engine/draftEngine';
import {
  advanceSeasonDays,
  createSeasonState,
  getStandings,
  pickSeasonMvp,
} from './engine/simEngine';
import { SetupScreen } from './components/SetupScreen';
import { DraftScreen } from './components/DraftScreen';
import { LineupScreen } from './components/LineupScreen';
import { SeasonScreen } from './components/SeasonScreen';
import { AwardsScreen } from './components/AwardsScreen';

type AppScreen = 'setup' | 'draft' | 'lineup' | 'season' | 'awards';

const DEFAULT_FRANCHISES = [
  'giants',
  'tigers',
  'hawks',
  'lions',
  'dragons',
  'buffaloes',
];
const PERSONALITIES: CpuPersonality[] = ['balanced', 'offense', 'pitching'];

function createInitialConfig(): GameConfig {
  const savedFilter = loadLastFilter();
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
      perTeamPoolSize: 40,
      sharedPoolMultiplier: 28,
      ...savedFilter,
    },
    teams: Array.from({ length: 6 }, (_, i) => {
      const fId = DEFAULT_FRANCHISES[i % DEFAULT_FRANCHISES.length];
      return {
        id: `t${i + 1}`,
        name:
          i < 2
            ? `P${i + 1} チーム`
            : `CPU ${FRANCHISE_BY_ID[fId]?.shortName ?? i + 1}`,
        isHuman: i < 2,
        accentColor: TEAM_ACCENT_COLORS[i % TEAM_ACCENT_COLORS.length],
        personality: PERSONALITIES[i % PERSONALITIES.length],
        assignedFranchiseId: fId,
        assignedExactTeams: [],
      };
    }),
  };
}

export default function App() {
  const [dataset, setDataset] = useState<LoadedDataset | null>(null);
  const [loadMsg, setLoadMsg] = useState('選手データを読み込み準備中...');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [screen, setScreen] = useState<AppScreen>('setup');
  const [config, setConfig] = useState<GameConfig>(() => createInitialConfig());
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [season, setSeason] = useState<SeasonState | null>(null);
  const [hallOfFame, setHallOfFame] = useState<SeasonRecord[]>(() =>
    loadHallOfFame(),
  );
  const [savedSeasonId, setSavedSeasonId] = useState<string | null>(null);

  const fetchData = useCallback(async (forceRefresh = false) => {
    setLoadError(null);
    setDataset(null);
    try {
      const ds = await loadNpbDataset({
        forceRefresh,
        onProgress: setLoadMsg,
      });
      setDataset(ds);
      const prevMax = loadLastKnownMaxYear();
      setConfig((prev) => {
        const shouldBumpEnd =
          prevMax === null ||
          prev.filter.yearEnd === prevMax ||
          prev.filter.yearEnd > ds.yearRange.max;
        const nextStart = Math.max(ds.yearRange.min, Math.min(ds.yearRange.max, prev.filter.yearStart));
        const nextEnd = shouldBumpEnd
          ? ds.yearRange.max
          : Math.max(nextStart, Math.min(ds.yearRange.max, prev.filter.yearEnd));
        if (nextStart === prev.filter.yearStart && nextEnd === prev.filter.yearEnd) {
          return prev;
        }
        const nextConfig = {
          ...prev,
          filter: { ...prev.filter, yearStart: nextStart, yearEnd: nextEnd },
        };
        saveLastFilter(nextConfig.filter);
        return nextConfig;
      });
      saveLastKnownMaxYear(ds.yearRange.max);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'データの読み込みに失敗しました',
      );
    }
  }, []);

  useEffect(() => {
    void fetchData(false);
  }, [fetchData]);

  const handleChangeConfig = (next: GameConfig) => {
    setConfig(next);
    saveLastFilter(next.filter);
  };

  const handleStartDraft = () => {
    if (!dataset) return;
    const nextDraft = createDraftState(dataset.allCards, config);
    setDraft(nextDraft);
    setSeason(null);
    setSavedSeasonId(null);
    setScreen('draft');
  };

  const handleUpdateRoster = (updated: TeamRoster) => {
    if (!draft) return;
    setDraft({
      ...draft,
      rosters: { ...draft.rosters, [updated.teamId]: updated },
    });
  };

  const handleStartSeason = () => {
    if (!draft) return;
    const teams = draft.config.teams
      .map((t) => draft.rosters[t.id])
      .filter((r): r is TeamRoster => Boolean(r));
    setSeason(createSeasonState(teams));
    setSavedSeasonId(null);
    setScreen('season');
  };

  const handleAdvanceDays = (days: number) => {
    if (!season) return;
    const next = advanceSeasonDays(season, days);
    setSeason(next);

    if (next.isComplete && savedSeasonId === null) {
      const standings = getStandings(next);
      const champ = standings[0];
      const mvp = pickSeasonMvp(next);
      const id = `season_${Date.now()}`;
      setSavedSeasonId(id);
      if (champ) {
        const record: SeasonRecord = {
          id,
          savedAt: new Date().toISOString(),
          title: `${champ.teamName} 優勝`,
          championTeamName: champ.teamName,
          championIsHuman: champ.isHuman,
          championRecord: `${champ.w}勝${champ.l}敗${champ.t}分`,
          mvpText: mvp
            ? `MVP: ${mvp.playerName} (${mvp.year}) ${mvp.detail}`
            : '',
          filterSummary: formatFilterSummary(config.filter),
          standings: standings.map((s) => ({
            teamName: s.teamName,
            isHuman: s.isHuman,
            w: s.w,
            l: s.l,
            t: s.t,
            winPct: s.winPct,
          })),
        };
        setHallOfFame(saveHallOfFameEntry(record));
      }
    }
  };

  const handleCpuStep = useCallback(() => {
    setDraft((prev) => (prev ? runCpuWaiverStep(prev) : prev));
  }, []);

  if (loadError) {
    return (
      <div className="flex min-h-svh items-center justify-center p-6">
        <div className="max-w-md space-y-4 rounded-2xl border border-rose-500/40 bg-slate-900 p-6 text-center">
          <h1 className="text-lg font-black text-rose-300">
            データの読み込みに失敗しました
          </h1>
          <p className="text-xs text-slate-300">{loadError}</p>
          <button
            type="button"
            onClick={() => void fetchData(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-emerald-400"
          >
            <RefreshCw className="h-4 w-4" />
            再試行する
          </button>
        </div>
      </div>
    );
  }

  if (!dataset) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
        <Loader2 className="h-10 w-10 animate-spin text-emerald-400" />
        <div className="space-y-1">
          <h1 className="text-lg font-black text-white">
            NPB 年度別ドラフト＆高速ペナント
          </h1>
          <p className="text-xs text-slate-400">{loadMsg}</p>
        </div>
      </div>
    );
  }

  if (screen === 'draft' && draft) {
    return (
      <DraftScreen
        draft={draft}
        onSubmitBid={(teamId, cardId) =>
          setDraft((prev) => (prev ? submitSecretBid(prev, teamId, cardId) : prev))
        }
        onContinueReveal={() =>
          setDraft((prev) => (prev ? continueAfterBidReveal(prev) : prev))
        }
        onSubmitWaiver={(cardId) =>
          setDraft((prev) => (prev ? submitWaiverPick(prev, cardId) : prev))
        }
        onRunCpuStep={handleCpuStep}
        onAutoComplete={() =>
          setDraft((prev) => (prev ? autoCompleteDraft(prev) : prev))
        }
        onRerollPool={() =>
          setDraft((prev) =>
            prev ? rerollDraftPool(prev, dataset.allCards) : prev,
          )
        }
        onProceedToLineup={() => setScreen('lineup')}
        onBackToSetup={() => setScreen('setup')}
      />
    );
  }

  if (screen === 'lineup' && draft) {
    return (
      <LineupScreen
        rosters={draft.rosters}
        teamIds={draft.config.teams.map((t) => t.id)}
        onUpdateRoster={handleUpdateRoster}
        onStartSeason={handleStartSeason}
        onBackToDraft={() => setScreen('draft')}
      />
    );
  }

  if (screen === 'season' && season) {
    return (
      <SeasonScreen
        season={season}
        onAdvanceDays={handleAdvanceDays}
        onOpenAwards={() => setScreen('awards')}
      />
    );
  }

  if (screen === 'awards' && season) {
    return (
      <AwardsScreen
        season={season}
        filterSummary={formatFilterSummary(config.filter)}
        onReplaySameRules={handleStartDraft}
        onBackToSetup={() => setScreen('setup')}
        onBackToSeasonStats={() => setScreen('season')}
      />
    );
  }

  return (
    <SetupScreen
      allCards={dataset.allCards}
      rawCounts={dataset.rawCount}
      dataSource={dataset.source}
      yearRange={dataset.yearRange}
      availableTeams={dataset.availableTeams}
      dataUpdatedAt={dataset.dataUpdatedAt}
      wasUpdatedFromServer={dataset.wasUpdatedFromServer}
      config={config}
      hallOfFame={hallOfFame}
      onChangeConfig={handleChangeConfig}
      onStartDraft={handleStartDraft}
      onForceRefreshData={() => void fetchData(true)}
      onClearHof={() => {
        clearHallOfFame();
        setHallOfFame([]);
      }}
    />
  );
}
