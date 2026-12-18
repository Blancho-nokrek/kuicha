import type { ClientMessage, ServerMessage } from '../../shared/mobaTypes';

export type NetworkStatus = 'connecting' | 'connected' | 'reconnecting';

export class MobaNetworkClient {
  private ws: WebSocket | null = null;
  private listeners: Set<(msg: ServerMessage) => void> = new Set();
  private statusListeners: Set<(status: NetworkStatus) => void> = new Set();
  private pingListeners: Set<(ms: number) => void> = new Set();
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private destroyed = false;
  public status: NetworkStatus = 'connecting';

  public connect(): void {
    if (this.destroyed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.setStatus(this.ws ? 'reconnecting' : 'connecting');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.setStatus('connected');
      this.send({ type: 'list_rooms' });
      this.startPingLoop();
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as ServerMessage;
        if (msg.type === 'pong') {
          const rtt = Math.max(1, Math.round(Date.now() - msg.ts));
          this.pingListeners.forEach((cb) => cb(rtt));
          return;
        }
        this.listeners.forEach((cb) => cb(msg));
      } catch {
        // Ignore malformed packets
      }
    };

    ws.onclose = () => {
      this.stopPingLoop();
      if (!this.destroyed) {
        this.setStatus('reconnecting');
        if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = window.setTimeout(() => this.connect(), 1500);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  public disconnect(): void {
    this.destroyed = true;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public onMessage(cb: (msg: ServerMessage) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public onStatus(cb: (status: NetworkStatus) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.status);
    return () => this.statusListeners.delete(cb);
  }

  public onPing(cb: (ms: number) => void): () => void {
    this.pingListeners.add(cb);
    return () => this.pingListeners.delete(cb);
  }

  private setStatus(status: NetworkStatus): void {
    this.status = status;
    this.statusListeners.forEach((cb) => cb(status));
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', ts: Date.now() });
    }, 3000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
