import {
  CaptainId,
  CombatEffectEvent,
  PlayerPrivateState,
  Resources,
  RoomExpansions,
  RoomSnapshot,
  Vec2,
} from './types.js';

export interface ServerToClientEvents {
  'room:snapshot': (snapshot: RoomSnapshot) => void;
  'player:private': (state: PlayerPrivateState) => void;
  'vfx:event': (evt: CombatEffectEvent) => void;
  'haptic:pulse': (pattern: number[]) => void;
  'audio:cue': (
    cue:
      | 'cannon'
      | 'explosion'
      | 'splash'
      | 'coin'
      | 'build'
      | 'bell'
      | 'kraken'
      | 'card'
      | 'victory'
      | 'bullet_time'
      | 'dice'
  ) => void;
  'room:error': (messageHe: string) => void;
}

export interface ClientToServerEvents {
  // TV Host events
  'tv:create_room': (cb: (res: { roomCode: string; joinUrlBase: string }) => void) => void;
  'tv:attach_room': (
    payload: { roomCode: string },
    cb: (res: { ok: boolean; error?: string }) => void
  ) => void;

  // Player / Admin events
  'player:create_room': (
    payload: { name: string; sessionToken: string },
    cb: (res: { ok: boolean; roomCode?: string; playerId?: string; error?: string }) => void
  ) => void;
  'player:join': (
    payload: { roomCode: string; name: string; sessionToken: string },
    cb: (res: { ok: boolean; playerId?: string; isAdmin?: boolean; error?: string }) => void
  ) => void;
  'player:select_captain': (payload: { captainId: CaptainId }) => void;

  // Admin controls (available to Room Creator/Admin on phone or TV fallback)
  'admin:set_expansions': (payload: Partial<RoomExpansions>) => void;
  'admin:randomize_map': () => void;
  'admin:start_match': () => void;
  'admin:reset_room': () => void;
  'admin:toggle_pause': () => void;
  'admin:add_bot': () => void; // Optional helper for testing or filling seats

  // Turn control
  'turn:roll_dice': () => void;
  'turn:end': () => void;

  // Real-time Sailing & Combat
  'ship:set_waypoint': (payload: Vec2) => void;
  'ship:toggle_anchor': () => void;
  'ship:fire_broadside': (payload: { side: 'auto' | 'port' | 'starboard' }) => void;
  'ship:sprint': () => void;

  // Island Building & Economy
  'island:upgrade': (payload: { islandId: string; upgrade: 'wall' | 'tower' | 'port' }) => void;

  // Tortuga Trading
  'trade:propose': (payload: {
    toPlayerId: string;
    offer: Partial<Resources>;
    request: Partial<Resources>;
  }) => void;
  'trade:respond': (payload: { tradeId: string; accept: boolean }) => void;

  // Chaos Cards & Bullet-Time Interrupts
  'card:play': (payload: { instanceId: string; targetPlayerId?: string }) => void;
  'interrupt:pass': () => void;
}
