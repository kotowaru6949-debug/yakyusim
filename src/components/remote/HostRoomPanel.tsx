import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Loader2, LogOut, Smartphone, Wifi, WifiOff } from 'lucide-react';
import type { TeamSetup } from '../../types/game';
import type { HostStatus } from '../../remote/peerHost';
import { buildJoinUrl } from '../../remote/protocol';

interface HostRoomPanelProps {
  roomCode: string | null;
  status: HostStatus;
  error: string | null;
  teams: TeamSetup[];
  connectedTeamMap: Record<string, { peerId: string; guestName?: string }>;
  onOpenRoom: () => void;
  onCloseRoom: () => void;
  onKickTeam: (teamId: string) => void;
  onEnterGuestMode: () => void;
}

export function HostRoomPanel({
  roomCode,
  status,
  error,
  teams,
  connectedTeamMap,
  onOpenRoom,
  onCloseRoom,
  onKickTeam,
  onEnterGuestMode,
}: HostRoomPanelProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const joinUrl = roomCode ? buildJoinUrl(roomCode) : null;

  useEffect(() => {
    if (!joinUrl || !roomCode) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(joinUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#020617', light: '#f8fafc' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [joinUrl, roomCode]);

  const handleCopy = async () => {
    if (!joinUrl) return;
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const humanTeams = teams.filter((t) => t.isHuman);

  if (!roomCode) {
    return (
      <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex items-center gap-2 text-xs font-bold text-sky-300">
          <Smartphone className="h-4 w-4" />
          スマホ連携ドラフト（登録不要・P2P）
        </div>
        <p className="text-[11px] leading-relaxed text-slate-400">
          親PCにQRコードを表示し、他プレイヤーは自分のスマホから秘密入札＆指名ができます。
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={onOpenRoom}
            className="flex-1 rounded-xl border border-sky-400/50 bg-sky-500/20 px-3 py-2 text-xs font-black text-sky-200 transition hover:bg-sky-500/30"
          >
            QR参加ルームを開く
          </button>
          <button
            type="button"
            onClick={onEnterGuestMode}
            className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-[11px] font-bold text-slate-300 transition hover:bg-slate-700 hover:text-white"
          >
            部屋に参加
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-2xl border border-sky-500/40 bg-slate-900/95 p-4 shadow-xl">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-sky-300">
          {status === 'opening' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : status === 'open' ? (
            <Wifi className="h-4 w-4 text-emerald-400" />
          ) : (
            <WifiOff className="h-4 w-4 text-rose-400" />
          )}
          スマホ参加ルーム
        </div>
        <button
          type="button"
          onClick={onCloseRoom}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[10px] font-bold text-slate-400 hover:text-white"
        >
          <LogOut className="h-3 w-3" />
          閉じる
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-2 text-[11px] text-rose-200">
          {error}
        </div>
      )}

      <div className="flex flex-col items-center gap-2 rounded-xl bg-slate-950/80 p-3">
        {qrDataUrl && (
          <img
            src={qrDataUrl}
            alt={`ルーム ${roomCode} 参加用QRコード`}
            className="h-36 w-36 rounded-lg border border-slate-700 bg-white p-1"
          />
        )}
        <div className="text-center">
          <div className="text-[10px] font-bold tracking-widest text-slate-400">
            ROOM CODE
          </div>
          <div className="font-mono text-2xl font-black tracking-[0.22em] text-emerald-300">
            {roomCode}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11px] font-bold text-slate-200 transition hover:bg-slate-700"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              招待URLをコピーしました
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              招待URLをコピー
            </>
          )}
        </button>
      </div>

      <div className="space-y-1.5">
        <div className="text-[10px] font-bold text-slate-400">参加チーム接続状況</div>
        {humanTeams.map((t) => {
          const conn = connectedTeamMap[t.id];
          return (
            <div
              key={t.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px]"
            >
              <span className="flex min-w-0 items-center gap-1.5 font-bold text-white">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: t.accentColor }}
                />
                <span className="truncate">{t.name}</span>
              </span>
              {conn ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                    📱 接続済
                  </span>
                  <button
                    type="button"
                    onClick={() => onKickTeam(t.id)}
                    className="text-[10px] text-slate-500 hover:text-rose-400"
                    title="切断して親PC操作に戻す"
                  >
                    解除
                  </button>
                </div>
              ) : (
                <span className="shrink-0 text-[10px] text-slate-500">親PC操作</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
