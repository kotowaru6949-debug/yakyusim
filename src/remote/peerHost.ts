import Peer, { type DataConnection } from 'peerjs';
import {
  roomCodeToPeerId,
  type GuestToHostMessage,
  type HostToGuestMessage,
} from './protocol';

export type HostStatus = 'opening' | 'open' | 'error' | 'closed';

export interface PeerHostCallbacks {
  onStatusChange: (status: HostStatus, error?: string) => void;
  onGuestConnected: (peerId: string) => void;
  onGuestDisconnected: (peerId: string) => void;
  onMessage: (peerId: string, msg: GuestToHostMessage) => void;
}

export interface PeerHostHandle {
  broadcast: (msg: HostToGuestMessage) => void;
  sendToPeer: (peerId: string, msg: HostToGuestMessage) => void;
  disconnectPeer: (peerId: string) => void;
  destroy: () => void;
}

export function createPeerHost(
  roomCode: string,
  callbacks: PeerHostCallbacks,
): PeerHostHandle {
  const peerId = roomCodeToPeerId(roomCode);
  const conns = new Map<string, DataConnection>();
  let destroyed = false;

  callbacks.onStatusChange('opening');

  const peer = new Peer(peerId, { debug: 0 });

  peer.on('open', () => {
    if (!destroyed) callbacks.onStatusChange('open');
  });

  peer.on('connection', (conn) => {
    const guestId = conn.peer;
    conns.set(guestId, conn);

    conn.on('open', () => {
      if (!destroyed) callbacks.onGuestConnected(guestId);
    });

    conn.on('data', (data) => {
      if (destroyed) return;
      if (data && typeof data === 'object' && 'type' in data) {
        callbacks.onMessage(guestId, data as GuestToHostMessage);
      }
    });

    const handleClose = () => {
      conns.delete(guestId);
      if (!destroyed) callbacks.onGuestDisconnected(guestId);
    };

    conn.on('close', handleClose);
    conn.on('error', handleClose);
  });

  peer.on('error', (err) => {
    if (destroyed) return;
    const msg =
      err.type === 'unavailable-id'
        ? 'ルームコードが既に使用中です。別のコードで開き直してください。'
        : err.message || 'P2P接続エラーが発生しました';
    callbacks.onStatusChange('error', msg);
  });

  peer.on('disconnected', () => {
    if (destroyed) return;
    try {
      peer.reconnect();
    } catch {
      // ignore reconnect errors during teardown
    }
  });

  return {
    broadcast(msg) {
      for (const conn of conns.values()) {
        if (conn.open) {
          try {
            conn.send(msg);
          } catch {
            // ignore broken pipe
          }
        }
      }
    },
    sendToPeer(targetPeerId, msg) {
      const conn = conns.get(targetPeerId);
      if (conn && conn.open) {
        try {
          conn.send(msg);
        } catch {
          // ignore
        }
      }
    },
    disconnectPeer(targetPeerId) {
      const conn = conns.get(targetPeerId);
      if (conn) {
        conns.delete(targetPeerId);
        try {
          conn.close();
        } catch {
          // ignore
        }
      }
    },
    destroy() {
      destroyed = true;
      for (const conn of conns.values()) {
        try {
          conn.close();
        } catch {
          // ignore
        }
      }
      conns.clear();
      try {
        peer.destroy();
      } catch {
        // ignore
      }
      callbacks.onStatusChange('closed');
    },
  };
}
