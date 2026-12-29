import { useMemo } from 'react';
import { Award, RotateCcw, Settings, Shield, Sparkles, Trophy } from 'lucide-react';
import type { SeasonState } from '../types/game';
import {
  getBestNine,
  getGoldenGloves,
  getLeaderboards,
  getStandings,
  pickSeasonMvp,
} from '../engine/simEngine';
import { formatAvg } from './ui/RankBadge';

interface AwardsScreenProps {
  season: SeasonState;
  filterSummary: string;
  onReplaySameRules: () => void;
  onBackToSetup: () => void;
  onBackToSeasonStats: () => void;
}

export function AwardsScreen({
  season,
  filterSummary,
  onReplaySameRules,
  onBackToSetup,
  onBackToSeasonStats,
}: AwardsScreenProps) {
  const standings = useMemo(() => getStandings(season), [season]);
  const leaders = useMemo(() => getLeaderboards(season), [season]);
  const mvp = useMemo(() => pickSeasonMvp(season), [season]);
  const bestNine = useMemo(() => getBestNine(season), [season]);
  const goldenGloves = useMemo(() => getGoldenGloves(season), [season]);
  const champ = standings[0];

  const titles = [
    { label: '首位打者', entry: leaders.avg[0] },
    { label: '本塁打王', entry: leaders.hr[0] },
    { label: '打点王', entry: leaders.rbi[0] },
    { label: '盗塁王', entry: leaders.sb[0] },
    { label: '最高OPS', entry: leaders.ops[0] },
    { label: '最優秀防御率', entry: leaders.era[0] },
    { label: '最多勝利', entry: leaders.w[0] },
    { label: '最多奪三振', entry: leaders.so[0] },
    { label: '最多セーブ', entry: leaders.sv[0] },
    { label: '最優秀中継ぎ', entry: leaders.hld[0] },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      {/* Champion Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-amber-400/40 bg-gradient-to-br from-amber-950/60 via-slate-900 to-emerald-950/50 p-7 text-center shadow-2xl">
        <div className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/20 px-3 py-1 text-xs font-black tracking-widest text-amber-300">
          <Trophy className="h-4 w-4" />
          PENNANT CHAMPION
        </div>
        <h1 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
          {champ?.teamName} 優勝！
        </h1>
        {champ && (
          <p className="mt-2 text-sm font-bold tabular-nums text-amber-200">
            {champ.w}勝 {champ.l}敗 {champ.t}分（勝率 {formatAvg(champ.winPct)}）/ 得失点差{' '}
            {champ.runDiff >= 0 ? `+${champ.runDiff}` : champ.runDiff}
          </p>
        )}
        <p className="mt-1 text-xs text-slate-400">ルール: {filterSummary}</p>

        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <button
            type="button"
            onClick={onReplaySameRules}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-black text-slate-950 transition hover:bg-emerald-400"
          >
            <RotateCcw className="h-4 w-4" />
            同じルールでもう1回
          </button>
          <button
            type="button"
            onClick={onBackToSeasonStats}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-bold text-slate-200 transition hover:bg-slate-700"
          >
            成績表を確認
          </button>
          <button
            type="button"
            onClick={onBackToSetup}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-bold text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <Settings className="h-4 w-4" />
            縛り・設定に戻る
          </button>
        </div>
      </section>

      {/* MVP */}
      {mvp && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-fuchsia-500/40 bg-gradient-to-r from-fuchsia-950/35 to-slate-900 p-5">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-black tracking-widest text-fuchsia-300">
              <Sparkles className="h-4 w-4" />
              最優秀選手（シーズンMVP）
            </div>
            <div className="text-2xl font-black text-white">
              {mvp.playerName}
              <span className="ml-2 text-sm font-medium text-slate-400">
                （{mvp.year} {mvp.origTeam} / {mvp.teamName}）
              </span>
            </div>
          </div>
          <div className="rounded-xl border border-fuchsia-500/30 bg-slate-950/70 px-4 py-2 text-sm font-bold tabular-nums text-fuchsia-200">
            {mvp.detail}
          </div>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Individual Titles */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-5 lg:col-span-6">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-amber-300">
            <Award className="h-4 w-4" />
            個人タイトル受賞者
          </h2>
          <div className="space-y-2">
            {titles.map(({ label, entry }) =>
              entry ? (
                <div
                  key={label}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="mr-2 inline-block w-24 font-bold text-amber-300">{label}</span>
                    <span className="font-bold text-white">{entry.playerName}</span>
                    <span className="ml-1.5 text-[10px] text-slate-400">
                      ({entry.year} / {entry.teamName})
                    </span>
                  </div>
                  <span className="font-black tabular-nums text-emerald-300">
                    {entry.displayValue}
                  </span>
                </div>
              ) : null,
            )}
          </div>
        </section>

        {/* Best Nine */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-5 lg:col-span-6">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-sky-300">
            <Trophy className="h-4 w-4" />
            ベストナイン
          </h2>
          <div className="space-y-2">
            {bestNine.map((b, i) => (
              <div
                key={`${b.posLabel}_${i}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="mr-2 inline-block w-10 font-bold text-sky-300">
                    {b.posLabel}
                  </span>
                  <span className="font-bold text-white">{b.stats.playerName}</span>
                  <span className="ml-1.5 text-[10px] text-slate-400">
                    ({b.stats.year} / {b.stats.teamName})
                  </span>
                </div>
                <span className="shrink-0 tabular-nums text-slate-300">
                  {formatAvg(b.stats.avg)} {b.stats.hr}HR {b.stats.rbi}点
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Golden Gloves */}
      <section className="rounded-2xl border border-emerald-500/30 bg-slate-900/85 p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-emerald-300">
          <Shield className="h-4 w-4" />
          ゴールデングラブ賞（好守・守備力・捕球・失策から選出）
        </h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {goldenGloves.map((g, i) => (
            <div
              key={`${g.posLabel}_${g.stats.cardId}_${i}`}
              className="rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2.5 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-emerald-300">{g.posLabel}</span>
                <span className="text-[10px] tabular-nums text-slate-400">
                  守{Math.round(g.defenseScore)} / 捕{Math.round(g.fieldingScore)}
                </span>
              </div>
              <div className="mt-1 font-bold text-white">
                {g.stats.playerName}
                <span className="ml-1 text-[10px] font-normal text-slate-400">
                  ({g.stats.year} / {g.stats.teamName})
                </span>
              </div>
              <div className="mt-1 flex items-center gap-3 text-[10px] tabular-nums">
                <span className="font-bold text-teal-300">好守 {g.stats.savedHits}</span>
                <span className="text-rose-300/80">失策 {g.stats.e}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {season.transactions.length > 0 && (
        <section className="rounded-2xl border border-fuchsia-500/30 bg-slate-900/85 p-5 space-y-2">
          <h2 className="text-sm font-bold text-fuchsia-300">
            今季の電撃トレード・助っ人補強
          </h2>
          <div className="space-y-1.5 text-xs">
            {season.transactions.map((tx) => (
              <div
                key={tx.id}
                className="flex items-center gap-2 rounded-lg bg-slate-950/70 px-3 py-2"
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
    </div>
  );
}
