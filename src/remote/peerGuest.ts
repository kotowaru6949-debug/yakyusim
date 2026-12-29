import Peer, { type DataConnection } from 'peerjs';
import {
  roomCodeToPeerId,
  type GuestToHostMessage,
  type HostToGuestMessage,
} from './protocol';

export type GuestConnStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface PeerGuestCallbacks {
  onStatusChange: (status: GuestConnStatus, error?: string) => void;
  onMessage: (msg: HostToGuestMessage) => void;
}

export interface PeerGuestHandle {
  send: (msg: GuestToHostMessage) => void;
  destroy: () => void;
}

export function createPeerGuest(
  roomCode: string,
  callbacks: PeerGuestCallbacks,
): PeerGuestHandle {
  const hostPeerId = roomCodeToPeerId(roomCode);
  let conn: DataConnection | null = null;
  let destroyed = false;

  callbacks.onStatusChange('connecting');

  const peer = new Peer({ debug: 0 });

  peer.on('open', () => {
    if (destroyed) return;
    conn = peer.connect(hostPeerId, { reliable: true });

    conn.on('open', () => {
      if (!destroyed) callbacks.onStatusChange('connected');
    });

    conn.on('data', (data) => {
      if (destroyed) return;
      if (data && typeof data === 'object' && 'type' in data) {
        callbacks.onMessage(data as HostToGuestMessage);
      }
    });

    conn.on('close', () => {
      if (!destroyed) callbacks.onStatusChange('disconnected');
    });

    conn.on('error', (err) => {
      if (!destroyed) {
        callbacks.onStatusChange(
          'error',
          err.message || 'ホストとの通信が切断されました',
        );
      }
    });
  });

  peer.on('error', (err) => {
    if (destroyed) return;
    const msg =
      err.type === 'peer-unavailable'
        ? '指定されたルームが見つかりません。親PCがルームを開いているか確認してください。'
        : err.message || '接続エラーが発生しました';
    callbacks.onStatusChange('error', msg);
  });

  return {
    send(msg) {
      if (conn && conn.open) {
        try {
          conn.send(msg);
        } catch {
          // ignore
        }
      }
    },
    destroy() {
      destroyed = true;
      if (conn) {
        try {
          conn.close();
        } catch {
          // ignore
        }
        conn = null;
      }
      try {
        peer.destroy();
      } catch {
        // ignore
      }
    },
  };
}
