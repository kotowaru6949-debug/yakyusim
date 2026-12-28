import type { RankLetter } from '../../types/raw';
import type { Tier } from '../../types/player';

const RANK_STYLE: Record<RankLetter, string> = {
  S: 'bg-gradient-to-br from-fuchsia-500 to-rose-500 text-white border-fuchsia-300/60 shadow-sm shadow-fuchsia-500/30',
  A: 'bg-rose-500/90 text-white border-rose-300/50',
  B: 'bg-orange-500/90 text-white border-orange-300/50',
  C: 'bg-amber-400 text-slate-950 border-amber-200/60',
  D: 'bg-yellow-300 text-slate-950 border-yellow-200/60',
  E: 'bg-emerald-500/90 text-white border-emerald-300/50',
  F: 'bg-sky-500/90 text-white border-sky-300/50',
  G: 'bg-slate-600 text-slate-100 border-slate-400/40',
};

const TIER_STYLE: Record<Tier, string> = {
  S: 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 border-amber-200',
  A: 'bg-rose-500/20 text-rose-300 border-rose-400/40',
  B: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
  C: 'bg-slate-700/60 text-slate-300 border-slate-500/40',
};

export function RankBadge({
  rank,
  value,
  label,
  compact = false,
}: {
  rank: RankLetter;
  value: number;
  label?: string;
  compact?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {label && <span className="text-[10px] text-slate-400">{label}</span>}
      <span
        className={`inline-flex items-center justify-center rounded border font-black tabular-nums ${RANK_STYLE[rank]} ${
          compact ? 'px-1 py-0 text-[10px] min-w-[2.1rem]' : 'px-1.5 py-0.5 text-xs min-w-[2.5rem]'
        }`}
      >
        {rank}
        <span className="ml-0.5 font-bold opacity-95">{Math.round(value)}</span>
      </span>
    </span>
  );
}

export function TierBadge({ tier }: { tier: Tier }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-md border px-1.5 py-0.5 text-[10px] font-black tracking-wider ${TIER_STYLE[tier]}`}
    >
      {tier}
    </span>
  );
}

export function PosBadge({ pos }: { pos: string }) {
  let color = 'bg-slate-700/70 text-slate-200 border-slate-500/40';
  if (pos === '捕') color = 'bg-sky-500/20 text-sky-300 border-sky-400/40';
  else if (['一', '二', '三', '遊'].includes(pos))
    color = 'bg-amber-500/20 text-amber-300 border-amber-400/40';
  else if (pos === '外') color = 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40';
  else if (pos === '指' || pos === 'DH')
    color = 'bg-violet-500/20 text-violet-300 border-violet-400/40';
  else if (pos === 'SP' || pos === '先発')
    color = 'bg-rose-500/20 text-rose-300 border-rose-400/40';
  else if (pos === 'RP' || pos === '中継ぎ')
    color = 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40';
  else if (pos === 'CL' || pos === '抑え')
    color = 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/40';

  const label =
    pos === 'SP' ? '先発' : pos === 'RP' ? '中継' : pos === 'CL' ? '抑え' : pos;
  return (
    <span
      className={`inline-flex items-center justify-center rounded border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${color}`}
    >
      {label}
    </span>
  );
}

export function formatAvg(val: number): string {
  if (!Number.isFinite(val)) return '.000';
  return val >= 1 ? val.toFixed(3) : val.toFixed(3).replace(/^0/, '');
}

export function formatIp(ip: number): string {
  const full = Math.floor(ip);
  const frac = Math.round((ip - full) * 3);
  if (frac === 0) return `${full}.0`;
  if (frac === 3) return `${full + 1}.0`;
  return `${full}.${frac}`;
}
