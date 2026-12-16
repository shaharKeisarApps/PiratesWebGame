import { io, Socket } from 'socket.io-client';
import { ClientToServerEvents, ServerToClientEvents } from '@corsairs/shared';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function createGameSocket(): GameSocket {
  return io({
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
  });
}

export function getOrCreateSessionToken(roomCode: string): string {
  const key = `corsairs_session_${roomCode.toUpperCase()}`;
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const fresh = `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  localStorage.setItem(key, fresh);
  return fresh;
}

export function getGlobalSessionToken(): string {
  const key = 'corsairs_global_session';
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const fresh = `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  localStorage.setItem(key, fresh);
  return fresh;
}
