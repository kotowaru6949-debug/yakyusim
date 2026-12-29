import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  getPoolForTeam,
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
import {
  FOREIGN_DRAFT_CHECKPOINTS,
  autoCompleteForeignDraft,
  executeTrade,
  pickForeignDraftPlayer,
  runCpuForeignDraftStep,
  shouldTriggerForeignDraft,
  startForeignDraftEvent,
  updateInSeasonRoster,
} from './engine/transactionEngine';
import type { RosterSlotKey } from './types/player';
import {
  buildRoomSnapshot,
  generateRoomCode,
  getRoomCodeFromUrl,
  type GuestToHostMessage,
} from './remote/protocol';
import {
  createPeerHost,
  type HostStatus,
  type PeerHostHandle,
} from './remote/peerHost';
import { SetupScreen } from './components/SetupScreen';
import { DraftScreen } from './components/DraftScreen';
import { LineupScreen } from './components/LineupScreen';
import { SeasonScreen } from './components/SeasonScreen';
import { AwardsScreen } from './components/AwardsScreen';
import { GuestApp } from './components/remote/GuestApp';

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
  const [urlRoomCode] = useState<string | null>(() => getRoomCodeFromUrl());
  const [isGuestMode, setIsGuestMode] = useState<boolean>(() => Boolean(urlRoomCode));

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

  // --- Remote Host (PeerJS) State ---
  const [remoteRoomCode, setRemoteRoomCode] = useState<string | null>(null);
  const [remoteStatus, setRemoteStatus] = useState<HostStatus>('closed');
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [connectedTeamMap, setConnectedTeamMap] = useState<
    Record<string, { peerId: string; guestName?: string }>
  >({});
  const [hostOverrideTeamIds, setHostOverrideTeamIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [poolVersion, setPoolVersion] = useState(0);

  const hostRef = useRef<PeerHostHandle | null>(null);
  const latestStateRef = useRef({
    screen,
    config,
    draft,
    season,
    connectedTeamMap,
    remoteRoomCode,
    poolVersion,
  });
  latestStateRef.current = {
    screen,
    config,
    draft,
    season,
    connectedTeamMap,
    remoteRoomCode,
    poolVersion,
  };

  const remoteConnectedTeamIds = useMemo(
    () => new Set(Object.keys(connectedTeamMap)),
    [connectedTeamMap],
  );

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
        const nextStart = Math.max(
          ds.yearRange.min,
          Math.min(ds.yearRange.max, prev.filter.yearStart),
        );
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
    if (!isGuestMode) {
      void fetchData(false);
    }
  }, [fetchData, isGuestMode]);

  // --- Host PeerJS Message Handler ---
  const sendPoolToPeer = useCallback((peerId: string, teamId: string) => {
    const { draft: d, poolVersion: pv } = latestStateRef.current;
    if (!d || !hostRef.current) return;
    hostRef.current.sendToPeer(peerId, {
      type: 'POOL_SYNC',
      poolVersion: pv,
      cards: getPoolForTeam(d, teamId),
    });
  }, []);

  const handleGuestMessage = useCallback(
    (peerId: string, msg: GuestToHostMessage) => {
      const curr = latestStateRef.current;
      const sendSnapToPeer = () => {
        if (!curr.remoteRoomCode || !hostRef.current) return;
        hostRef.current.sendToPeer(peerId, {
          type: 'STATE_SYNC',
          snapshot: buildRoomSnapshot({
            roomCode: curr.remoteRoomCode,
            screen: curr.screen,
            config: curr.config,
            connectedTeamMap: curr.connectedTeamMap,
            draft: curr.draft,
            season: curr.season,
          }),
        });
      };

      if (msg.type === 'HELLO') {
        sendSnapToPeer();
        if (msg.reclaimTeamId) {
          const team = curr.config.teams
            .slice(0, curr.config.leagueSize)
            .find((t) => t.id === msg.reclaimTeamId && t.isHuman);
          if (team) {
            const owner = curr.connectedTeamMap[team.id];
            if (!owner || owner.peerId === peerId) {
              setConnectedTeamMap((prev) => ({
                ...prev,
                [team.id]: { peerId, guestName: msg.guestName },
              }));
              hostRef.current?.sendToPeer(peerId, {
                type: 'CLAIM_ACK',
                teamId: team.id,
                ok: true,
              });
              sendPoolToPeer(peerId, team.id);
            }
          }
        }
        return;
      }

      if (msg.type === 'CLAIM_TEAM') {
        const team = curr.config.teams
          .slice(0, curr.config.leagueSize)
          .find((t) => t.id === msg.teamId && t.isHuman);
        if (!team) {
          hostRef.current?.sendToPeer(peerId, {
            type: 'CLAIM_ACK',
            teamId: msg.teamId,
            ok: false,
            reason: 'そのチームは選択できません',
          });
          return;
        }
        const existing = curr.connectedTeamMap[team.id];
        if (existing && existing.peerId !== peerId) {
          hostRef.current?.sendToPeer(peerId, {
            type: 'CLAIM_ACK',
            teamId: msg.teamId,
            ok: false,
            reason: 'すでに他のプレイヤーが使用中です',
          });
          return;
        }
        setConnectedTeamMap((prev) => {
          const next = { ...prev };
          for (const [k, v] of Object.entries(next)) {
            if (v.peerId === peerId) delete next[k];
          }
          next[team.id] = { peerId, guestName: msg.guestName };
          return next;
        });
        setHostOverrideTeamIds((prev) => {
          if (!prev.has(team.id)) return prev;
          const next = new Set(prev);
          next.delete(team.id);
          return next;
        });
        hostRef.current?.sendToPeer(peerId, {
          type: 'CLAIM_ACK',
          teamId: team.id,
          ok: true,
        });
        if (curr.draft) {
          sendPoolToPeer(peerId, team.id);
        }
        return;
      }

      if (msg.type === 'RENAME_TEAM') {
        setConfig((prev) => ({
          ...prev,
          teams: prev.teams.map((t) =>
            t.id === msg.teamId ? { ...t, name: msg.name.slice(0, 16) } : t,
          ),
        }));
        return;
      }

      if (msg.type === 'SUBMIT_BID') {
        if (curr.connectedTeamMap[msg.teamId]?.peerId !== peerId) return;
        setDraft((prev) =>
          prev ? submitSecretBid(prev, msg.teamId, msg.cardId) : prev,
        );
        return;
      }

      if (msg.type === 'SUBMIT_WAIVER') {
        if (curr.connectedTeamMap[msg.teamId]?.peerId !== peerId) return;
        setDraft((prev) => {
          if (!prev || prev.phase !== 'waiver_pick') return prev;
          const expected = prev.waiverOrder[prev.waiverIndex];
          if (expected !== msg.teamId) return prev;
          return submitWaiverPick(prev, msg.cardId);
        });
        return;
      }

      if (msg.type === 'PICK_FOREIGN_DRAFT') {
        if (curr.connectedTeamMap[msg.teamId]?.peerId !== peerId) return;
        setSeason((prev) => {
          if (!prev || !prev.activeForeignDraft) return prev;
          const res = pickForeignDraftPlayer(
            prev,
            msg.teamId,
            msg.cardId,
            msg.replaceSlot,
          );
          return 'error' in res ? prev : res;
        });
        return;
      }

      if (msg.type === 'UPDATE_LINEUP') {
        if (curr.connectedTeamMap[msg.teamId]?.peerId !== peerId) return;
        setDraft((prev) => {
          if (!prev) return prev;
          const existing = prev.rosters[msg.teamId];
          if (!existing) return prev;
          return {
            ...prev,
            rosters: {
              ...prev.rosters,
              [msg.teamId]: {
                ...existing,
                slots: msg.slots,
                battingOrder: msg.battingOrder,
                rotationOrder: msg.rotationOrder,
                bullpenOrder: msg.bullpenOrder,
                closerSlot: msg.closerSlot,
              },
            },
          };
        });
      }
    },
    [sendPoolToPeer],
  );

  const handleOpenRoom = useCallback(() => {
    hostRef.current?.destroy();
    const code = generateRoomCode();
    setRemoteRoomCode(code);
    setRemoteError(null);
    setConnectedTeamMap({});
    const handle = createPeerHost(code, {
      onStatusChange: (status, err) => {
        setRemoteStatus(status);
        setRemoteError(err ?? null);
      },
      onGuestConnected: () => {
        // Guest will send HELLO and receive snapshot
      },
      onGuestDisconnected: (peerId) => {
        setConnectedTeamMap((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const [tid, info] of Object.entries(next)) {
            if (info.peerId === peerId) {
              delete next[tid];
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      onMessage: handleGuestMessage,
    });
    hostRef.current = handle;
  }, [handleGuestMessage]);

  const handleCloseRoom = useCallback(() => {
    hostRef.current?.destroy();
    hostRef.current = null;
    setRemoteRoomCode(null);
    setRemoteStatus('closed');
    setRemoteError(null);
    setConnectedTeamMap({});
    setHostOverrideTeamIds(new Set());
  }, []);

  const handleKickTeam = useCallback((teamId: string) => {
    const info = latestStateRef.current.connectedTeamMap[teamId];
    if (info) {
      hostRef.current?.disconnectPeer(info.peerId);
    }
    setConnectedTeamMap((prev) => {
      const next = { ...prev };
      delete next[teamId];
      return next;
    });
  }, []);

  // Cleanup PeerJS host on unmount
  useEffect(() => {
    return () => {
      hostRef.current?.destroy();
    };
  }, []);

  // Broadcast STATE_SYNC whenever room-relevant state changes
  useEffect(() => {
    if (!remoteRoomCode || !hostRef.current) return;
    hostRef.current.broadcast({
      type: 'STATE_SYNC',
      snapshot: buildRoomSnapshot({
        roomCode: remoteRoomCode,
        screen,
        config,
        connectedTeamMap,
        draft,
        season,
      }),
    });
  }, [remoteRoomCode, screen, config, connectedTeamMap, draft, season]);

  // Send fresh POOL_SYNC whenever poolVersion increments (draft start or reroll)
  useEffect(() => {
    if (!remoteRoomCode || !draft || !hostRef.current) return;
    for (const [teamId, info] of Object.entries(connectedTeamMap)) {
      hostRef.current.sendToPeer(info.peerId, {
        type: 'POOL_SYNC',
        poolVersion,
        cards: getPoolForTeam(draft, teamId),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poolVersion, remoteRoomCode]);

  const handleToggleHostOverride = useCallback((teamId: string) => {
    setHostOverrideTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  }, []);

  const handleChangeConfig = (next: GameConfig) => {
    setConfig(next);
    saveLastFilter(next.filter);
  };

  const handleStartDraft = () => {
    if (!dataset) return;
    const nextDraft = createDraftState(dataset.allCards, config);
    setDraft(nextDraft);
    setPoolVersion((v) => v + 1);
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
    setSeason(
      createSeasonState(teams, {
        foreignDraftCheckpoints: [...FOREIGN_DRAFT_CHECKPOINTS],
      }),
    );
    setSavedSeasonId(null);
    setScreen('season');
  };

  const handleExecuteTrade = (
    teamAId: string,
    slotA: RosterSlotKey,
    teamBId: string,
    slotB: RosterSlotKey,
  ): { ok: boolean; error?: string } => {
    if (!season) return { ok: false, error: 'シーズン情報がありません' };
    const result = executeTrade(season, teamAId, slotA, teamBId, slotB);
    if ('error' in result) return { ok: false, error: result.error };
    setSeason(result);
    return { ok: true };
  };

  const handlePickForeignDraft = (
    teamId: string,
    cardId: string,
    replaceSlot: RosterSlotKey,
  ) => {
    setSeason((prev) => {
      if (!prev) return prev;
      const res = pickForeignDraftPlayer(prev, teamId, cardId, replaceSlot);
      return 'error' in res ? prev : res;
    });
  };

  const handleCpuForeignDraftStep = useCallback(() => {
    setSeason((prev) => (prev ? runCpuForeignDraftStep(prev) : prev));
  }, []);

  const handleAutoCompleteForeignDraft = () => {
    setSeason((prev) => (prev ? autoCompleteForeignDraft(prev) : prev));
  };

  const handleUpdateInSeasonRoster = (updated: TeamRoster) => {
    if (!season) return;
    setSeason(updateInSeasonRoster(season, updated));
  };

  const handleAdvanceDays = (days: number) => {
    if (!season || !dataset) return;
    let next = advanceSeasonDays(season, days);
    // Automatically open forced Foreign Player Draft at Day 50 / Day 95
    if (shouldTriggerForeignDraft(next) !== null) {
      next = startForeignDraftEvent(next, dataset.allCards, config.filter);
    }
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

  // --- Guest Smartphone Mode ---
  if (isGuestMode) {
    return (
      <GuestApp
        initialRoomCode={urlRoomCode}
        onExitToHost={() => {
          setIsGuestMode(false);
          if (window.location.search) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }}
      />
    );
  }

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
        remoteConnectedTeamIds={remoteConnectedTeamIds}
        hostOverrideTeamIds={hostOverrideTeamIds}
        onToggleHostOverride={handleToggleHostOverride}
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
        onRerollPool={() => {
          setDraft((prev) =>
            prev ? rerollDraftPool(prev, dataset.allCards) : prev,
          );
          setPoolVersion((v) => v + 1);
        }}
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
        remoteConnectedTeamIds={remoteConnectedTeamIds}
        hostOverrideTeamIds={hostOverrideTeamIds}
        onToggleHostOverride={handleToggleHostOverride}
        onAdvanceDays={handleAdvanceDays}
        onOpenAwards={() => setScreen('awards')}
        onExecuteTrade={handleExecuteTrade}
        onUpdateRoster={handleUpdateInSeasonRoster}
        onPickForeignDraft={handlePickForeignDraft}
        onCpuForeignDraftStep={handleCpuForeignDraftStep}
        onAutoCompleteForeignDraft={handleAutoCompleteForeignDraft}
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
      remoteRoomCode={remoteRoomCode}
      remoteStatus={remoteStatus}
      remoteError={remoteError}
      connectedTeamMap={connectedTeamMap}
      onOpenRoom={handleOpenRoom}
      onCloseRoom={handleCloseRoom}
      onKickTeam={handleKickTeam}
      onEnterGuestMode={() => setIsGuestMode(true)}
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
