import { Server, Socket } from 'socket.io';
import {
  BASE_DECK_CARD_IDS,
  CAPTAIN_LIST,
  CAPTAINS,
  CHAOS_CARDS,
  CaptainId,
  CardTriggerContext,
  ChaosCardId,
  ChaosCardInstance,
  ClientToServerEvents,
  CombatEffectEvent,
  CYCLE_DURATION_SEC,
  DICE_TOKENS,
  DiceRollState,
  DynamicTitlesState,
  EXPANSION_CHAOS_CARD_IDS,
  FACTION_COLORS,
  HE_STRINGS,
  INTERRUPT_INITIAL_SEC,
  INTERRUPT_RESET_SEC,
  ISLAND_NAMES_HE,
  ISLAND_POWERS,
  IslandPowerId,
  IslandState,
  KrakenState,
  LogEntry,
  LootCrateState,
  MAX_HAND_SIZE,
  MAX_PLAYERS,
  MIN_PLAYERS_TO_START,
  PlayerPrivateState,
  PlayerPublicState,
  Resources,
  ResourceType,
  RoomExpansions,
  RoomPhase,
  RoomSnapshot,
  ServerToClientEvents,
  ShipState,
  TradeOfferState,
  TURN_DURATION_SEC,
  TurnActionsState,
  TurnStep,
  UPGRADE_COSTS,
  Vec2,
  VICTORY_INFAMY,
  WindState,
  WORLD_RADIUS,
} from '@corsairs/shared';

interface InternalPlayer extends PlayerPublicState {
  sessionToken: string;
  socketId: string | null;
  hand: ChaosCardInstance[];
  isBot: boolean;
  botDecisionTimer: number;
}

const BOT_NAMES_HE = ['קפטן ברדק', 'שחורה-זקן', 'אנה התותחנית', 'יוסי המצולות', 'רובי השודדת', 'מרקו הרעם'];

export class GameRoom {
  public readonly roomCode: string;
  public readonly joinUrlBase: string;
  private io: Server<ClientToServerEvents, ServerToClientEvents>;

  private phase: RoomPhase = 'LOBBY';
  private paused = false;
  private timeScale = 1.0;
  private elapsed = 0;
  private cycleTimer = CYCLE_DURATION_SEC;
  private cycleNumber = 1;
  private turnPlayerId: string | null = null;
  private turnStep: TurnStep = 'ROLL_DICE';
  private turnTimer = TURN_DURATION_SEC;
  private turnNumber = 1;
  private turnsTakenInRound = 0;
  private turnActions: TurnActionsState = { moved: false, builtOrTraded: false, fired: false };
  private lastDiceRoll: DiceRollState | null = null;
  private duskFactor = 0.12;
  private wind: WindState = { angle: 0.45, speed: 1.0 };

  // Both OFF by default; Extension 1 = Captains (Basic), Extension 2 = Chaos Deck (stacks on Extension 1)
  private expansions: RoomExpansions = {
    captainsEnabled: false,
    chaosDeckEnabled: false,
  };

  private players = new Map<string, InternalPlayer>();
  private ships = new Map<string, ShipState>();
  private islands: IslandState[] = [];
  private lootCrates: LootCrateState[] = [];
  private kraken: KrakenState = { active: false, x: 0, z: 0, timer: 0, maxDuration: 8 };
  private titles: DynamicTitlesState = {
    terrorOfTheSeas: null,
    rulerOfArchipelago: null,
    masterBuilder: null,
  };
  private interrupt: RoomSnapshot['interrupt'] = null;
  private pendingTrades = new Map<string, TradeOfferState>();
  private winnerId: string | null = null;
  private logs: LogEntry[] = [];

  private pairInterruptCooldowns = new Map<string, number>();
  private towerCooldowns = new Map<string, number>();
  private tickHandle: NodeJS.Timeout | null = null;
  private snapshotCounter = 0;

  constructor(
    roomCode: string,
    joinUrlBase: string,
    io: Server<ClientToServerEvents, ServerToClientEvents>
  ) {
    this.roomCode = roomCode;
    this.joinUrlBase = joinUrlBase;
    this.io = io;
    this.initArchipelago(false);
    this.addLog(`חדר ${roomCode} נפתח! סרקו את ה-QR והצטרפו לזירת האימונים.`, 'info');
    this.startLoop();
  }

  private shuffleArray<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  private initArchipelago(randomize = false) {
    const baseResources: ResourceType[] = ['gold', 'wood', 'iron', 'rum', 'wood', 'iron', 'gold'];
    const baseTokens = [...DICE_TOKENS];
    const basePowers = Object.keys(ISLAND_POWERS) as IslandPowerId[];

    const resources = randomize ? this.shuffleArray(baseResources) : baseResources;
    const tokens = randomize ? this.shuffleArray(baseTokens) : baseTokens;
    const powers = randomize ? this.shuffleArray(basePowers) : basePowers;

    const baseLayout = [
      { x: 0, z: 0, r: 11.2 }, // טורטוגה
      { x: -48, z: -28, r: 9.0 },
      { x: 48, z: -24, r: 9.2 },
      { x: -42, z: 36, r: 8.6 },
      { x: 44, z: 34, r: 9.0 },
      { x: 2, z: -56, r: 8.2 },
      { x: -4, z: 58, r: 8.4 },
    ];

    const angleOffset = randomize ? Math.random() * Math.PI * 2 : 0;
    const layout = baseLayout.map((c, idx) => {
      if (!randomize || idx === 0) return c;
      const baseAngle = ((idx - 1) / 6) * Math.PI * 2 + angleOffset + (Math.random() - 0.5) * 0.35;
      const dist = 48 + Math.random() * 18;
      return {
        x: Math.round(Math.cos(baseAngle) * dist),
        z: Math.round(Math.sin(baseAngle) * dist),
        r: Number((8.2 + Math.random() * 1.4).toFixed(1)),
      };
    });

    this.islands = layout.map((c, idx) => ({
      id: `isl-${idx}`,
      name: ISLAND_NAMES_HE[idx] ?? `אי ${idx + 1}`,
      x: c.x,
      z: c.z,
      radius: c.r,
      resourceType: resources[idx % resources.length],
      diceToken: tokens[idx % tokens.length],
      powerId: powers[idx % powers.length],
      beaconTimer: 0,
      ownerId: null,
      ownerName: null,
      ownerColor: null,
      captureProgress: 0,
      capturingPlayerId: null,
      wallHp: 0,
      maxWallHp: 0,
      blockadedBy: null,
      blockadeColor: null,
      blockadeProgress: 0,
      upgrades: { wallLevel: 0, towerLevel: 0, portLevel: 0 },
      seed: randomize ? Math.random() * 100 : idx * 1.7 + 0.5,
    }));
  }

  private resetIslandOwnership() {
    for (const isl of this.islands) {
      isl.beaconTimer = 0;
      isl.ownerId = null;
      isl.ownerName = null;
      isl.ownerColor = null;
      isl.captureProgress = 0;
      isl.capturingPlayerId = null;
      isl.wallHp = 0;
      isl.maxWallHp = 0;
      isl.blockadedBy = null;
      isl.blockadeColor = null;
      isl.blockadeProgress = 0;
      isl.upgrades = { wallLevel: 0, towerLevel: 0, portLevel: 0 };
    }
  }

  private startLoop() {
    if (this.tickHandle) clearInterval(this.tickHandle);
    // 20Hz Authoritative Simulation Loop (50ms)
    this.tickHandle = setInterval(() => this.tick(0.05), 50);
  }

  public dispose() {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
  }

  public isEmpty(): boolean {
    return this.players.size === 0;
  }

  // === Player Join / Reconnection / Auto-Admin ===
  public joinPlayer(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    name: string,
    sessionToken: string,
    forceAdmin = false
  ): { ok: boolean; playerId?: string; isAdmin?: boolean; error?: string } {
    const trimmedName = (name || '').trim().slice(0, 18) || 'קפטן אלמוני';

    // Seamless Reconnection by sessionToken!
    for (const p of this.players.values()) {
      if (p.sessionToken === sessionToken) {
        p.socketId = socket.id;
        p.connected = true;
        if (trimmedName) p.name = trimmedName;
        const shp = this.ships.get(p.id);
        if (shp) shp.name = p.name;
        socket.join(this.roomCode);
        this.sendPrivateState(p);
        this.broadcastSnapshot();
        this.addLog(`${p.name} התחבר מחדש אל הספינה!`, 'info');
        return { ok: true, playerId: p.id, isAdmin: p.isAdmin };
      }
    }

    if (this.players.size >= MAX_PLAYERS) {
      return { ok: false, error: 'החדר מלא (עד 6 שחקנים)!' };
    }
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: 'המשחק כבר התחיל! ניתן לחזור רק עם מכשיר שכבר הצטרף.' };
    }

    const idx = this.players.size;
    const faction = FACTION_COLORS[idx % FACTION_COLORS.length];
    const hasHumanAdmin = Array.from(this.players.values()).some((p) => p.isAdmin && !p.isBot);
    const isAdmin = forceAdmin || !hasHumanAdmin;
    const playerId = `p-${Date.now().toString(36)}-${idx}`;

    const player: InternalPlayer = {
      id: playerId,
      name: trimmedName,
      isAdmin,
      connected: true,
      factionColor: faction.primary,
      accentColor: faction.accent,
      captainId: CAPTAIN_LIST[idx % CAPTAIN_LIST.length].id,
      resources: { wood: 45, iron: 35, rum: 25, gold: 45 },
      kills: 0,
      upgradesBuilt: 0,
      islandsOwned: 0,
      infamy: 0,
      handCount: 0,
      sessionToken,
      socketId: socket.id,
      hand: [],
      isBot: false,
      botDecisionTimer: 0,
    };

    this.players.set(playerId, player);
    this.spawnShipForPlayer(player, idx);
    socket.join(this.roomCode);
    this.sendPrivateState(player);
    this.broadcastSnapshot();
    this.emitAudio('bell');
    this.addLog(
      `${player.name} הצטרף ללובי${isAdmin ? ' (מנהל החדר)' : ''} ועלה על ספינת האימונים!`,
      'info'
    );
    return { ok: true, playerId, isAdmin };
  }

  public addBotPlayer(requesterSocketId: string) {
    if (!this.isAuthorizedAdmin(requesterSocketId)) return;
    if (this.phase !== 'LOBBY' || this.players.size >= MAX_PLAYERS) return;

    const idx = this.players.size;
    const faction = FACTION_COLORS[idx % FACTION_COLORS.length];
    const playerId = `bot-${Date.now().toString(36)}-${idx}`;
    const botName = BOT_NAMES_HE[idx % BOT_NAMES_HE.length];

    const bot: InternalPlayer = {
      id: playerId,
      name: `${botName} 🤖`,
      isAdmin: false,
      connected: true,
      factionColor: faction.primary,
      accentColor: faction.accent,
      captainId: CAPTAIN_LIST[idx % CAPTAIN_LIST.length].id,
      resources: { wood: 45, iron: 35, rum: 25, gold: 45 },
      kills: 0,
      upgradesBuilt: 0,
      islandsOwned: 0,
      infamy: 0,
      handCount: 0,
      sessionToken: `bot-token-${playerId}`,
      socketId: null,
      hand: [],
      isBot: true,
      botDecisionTimer: 1.5,
    };
    this.players.set(playerId, bot);
    this.spawnShipForPlayer(bot, idx);
    this.broadcastSnapshot();
    this.addLog(`${bot.name} הצטרף לארכיפלג!`, 'info');
  }

  private spawnShipForPlayer(p: InternalPlayer, slotIdx: number) {
    const ang = (slotIdx / Math.max(3, MAX_PLAYERS)) * Math.PI * 2 + 0.4;
    const dist = 34;
    const maxHp = this.expansions.captainsEnabled && p.captainId === 'iron_admiral' ? 130 : 100;
    const ship: ShipState = {
      id: p.id,
      playerId: p.id,
      name: p.name,
      factionColor: p.factionColor,
      accentColor: p.accentColor,
      x: Math.cos(ang) * dist,
      z: Math.sin(ang) * dist,
      yaw: ang + Math.PI / 2,
      speed: 7.5,
      hp: maxHp,
      maxHp,
      sinking: false,
      sinkProgress: 0,
      respawnTimer: 0,
      invulnerableTimer: 4.0,
      downwindBoost: false,
      targetWaypoint: null,
      anchored: false,
      sprintTimer: 0,
      broadsideCooldown: 0,
      cursedTimer: 0,
      shieldTimer: 0,
      tailwindTimer: 0,
      stormHijackTimer: 0,
      wetGunpowderTimer: 0,
      rumBoostTimer: 0,
    };
    this.ships.set(p.id, ship);
  }

  public handleDisconnect(socketId: string) {
    for (const p of this.players.values()) {
      if (p.socketId === socketId) {
        p.connected = false;
        p.socketId = null;
        this.broadcastSnapshot();
        break;
      }
    }
  }

  private getPlayerBySocket(socketId: string): InternalPlayer | undefined {
    for (const p of this.players.values()) {
      if (p.socketId === socketId) return p;
    }
    return undefined;
  }

  private isAuthorizedAdmin(socketId: string, allowTvHost = false): boolean {
    if (allowTvHost) return true;
    const p = this.getPlayerBySocket(socketId);
    return Boolean(p?.isAdmin);
  }

  // === Admin & Lobby Controls ===
  public setExpansions(socketId: string, patch: Partial<RoomExpansions>, allowTvHost = false) {
    if (this.phase !== 'LOBBY') return;
    if (!this.isAuthorizedAdmin(socketId, allowTvHost)) return;

    // Layered Extension Logic: Extension 2 (Chaos Deck) builds ON TOP of Extension 1 (Captains)
    if (typeof patch.chaosDeckEnabled === 'boolean') {
      this.expansions.chaosDeckEnabled = patch.chaosDeckEnabled;
      if (patch.chaosDeckEnabled) {
        this.expansions.captainsEnabled = true;
      }
    }
    if (typeof patch.captainsEnabled === 'boolean') {
      this.expansions.captainsEnabled = patch.captainsEnabled;
      if (!patch.captainsEnabled) {
        this.expansions.chaosDeckEnabled = false;
      }
    }

    this.addLog(
      `הגדרות הרחבות עודכנו: קפטנים אגדיים (${this.expansions.captainsEnabled ? 'פעיל' : 'כבוי'}), כאוס מוחלט (${this.expansions.chaosDeckEnabled ? 'פעיל' : 'כבוי'}).`,
      'info'
    );
    this.broadcastSnapshot();
  }

  public selectCaptain(socketId: string, captainId: CaptainId) {
    if (this.phase !== 'LOBBY') return;
    const p = this.getPlayerBySocket(socketId);
    if (!p || !CAPTAINS[captainId]) return;
    p.captainId = captainId;
    this.broadcastSnapshot();
  }

  public randomizeMap(socketId: string, allowTvHost = false) {
    if (this.phase !== 'LOBBY') return;
    if (!this.isAuthorizedAdmin(socketId, allowTvHost)) return;
    this.initArchipelago(true);
    this.emitAudio('dice');
    this.addLog('🗺️ המפה הוגרלה מחדש! איי הארכיפלג, הקוביות והכוחות התערבבו.', 'info');
    this.broadcastSnapshot();
  }

  public startMatch(socketId: string, allowTvHost = false) {
    if (this.phase !== 'LOBBY') return;
    if (!this.isAuthorizedAdmin(socketId, allowTvHost)) return;

    if (this.players.size < MIN_PLAYERS_TO_START) {
      const p = this.getPlayerBySocket(socketId);
      if (p?.socketId) {
        this.io.to(p.socketId).emit('room:error', `דרושים לפחות ${MIN_PLAYERS_TO_START} קפטנים כדי להפליג!`);
      }
      return;
    }

    this.phase = 'PLAYING';
    this.paused = false;
    this.timeScale = 1.0;
    this.cycleTimer = CYCLE_DURATION_SEC;
    this.cycleNumber = 1;
    this.winnerId = null;
    this.interrupt = null;
    this.lootCrates = [];
    this.pendingTrades.clear();
    this.resetIslandOwnership();

    const firstPlayer = Array.from(this.players.values())[0] ?? null;
    this.turnPlayerId = firstPlayer?.id ?? null;
    this.turnStep = 'ROLL_DICE';
    this.turnTimer = TURN_DURATION_SEC;
    this.turnNumber = 1;
    this.turnsTakenInRound = 0;
    this.turnActions = { moved: false, builtOrTraded: false, fired: false };
    this.lastDiceRoll = null;

    let idx = 0;
    for (const p of this.players.values()) {
      p.resources = { wood: 50, iron: 40, rum: 30, gold: 50 };
      p.kills = 0;
      p.upgradesBuilt = 0;
      p.islandsOwned = 0;
      p.infamy = 0;
      p.hand = [];

      // Deal starting Chaos Cards (2 base, or 3 for Sea Witch!)
      const startCards = this.expansions.captainsEnabled && p.captainId === 'sea_witch' ? 3 : 2;
      for (let c = 0; c < startCards; c++) {
        this.drawCardForPlayer(p);
      }
      p.handCount = p.hand.length;
      this.spawnShipForPlayer(p, idx++);
      this.sendPrivateState(p);
    }

    this.emitAudio('bell');
    this.broadcastHaptics([100, 50, 180]);
    this.addLog(
      `המפרשים הונפו! היעד: ${VICTORY_INFAMY} נקודות תהילה. תור #1: ${firstPlayer?.name ?? ''} — שלב 1: הטלת 2d6!`,
      'info'
    );
    this.broadcastSnapshot();
  }

  public resetRoom(socketId: string, allowTvHost = false) {
    if (!this.isAuthorizedAdmin(socketId, allowTvHost)) return;
    this.phase = 'LOBBY';
    this.paused = false;
    this.timeScale = 1.0;
    this.winnerId = null;
    this.interrupt = null;
    this.turnPlayerId = null;
    this.turnStep = 'ROLL_DICE';
    this.turnTimer = TURN_DURATION_SEC;
    this.turnNumber = 1;
    this.turnsTakenInRound = 0;
    this.turnActions = { moved: false, builtOrTraded: false, fired: false };
    this.lastDiceRoll = null;
    this.kraken.active = false;
    this.lootCrates = [];
    this.pendingTrades.clear();
    this.initArchipelago(false);

    let idx = 0;
    for (const p of this.players.values()) {
      p.kills = 0;
      p.upgradesBuilt = 0;
      p.islandsOwned = 0;
      p.infamy = 0;
      p.hand = [];
      p.handCount = 0;
      this.spawnShipForPlayer(p, idx++);
      this.sendPrivateState(p);
    }
    this.addLog('החדר אופס! חזרה לזירת האימונים בלובי.', 'info');
    this.broadcastSnapshot();
  }

  public togglePause(socketId: string, allowTvHost = false) {
    if (this.phase !== 'PLAYING' && this.phase !== 'INTERRUPT_BULLET_TIME') return;
    if (!this.isAuthorizedAdmin(socketId, allowTvHost)) return;
    this.paused = !this.paused;
    this.addLog(this.paused ? '⏸️ המשחק הושהה זמנית.' : '▶️ המשחק חודש!', 'info');
    this.broadcastSnapshot();
  }

  public rollDice(socketId: string) {
    if (this.phase !== 'PLAYING' || this.paused) return;
    const p = this.getPlayerBySocket(socketId);
    if (!p || p.id !== this.turnPlayerId || this.turnStep !== 'ROLL_DICE') return;
    this.executeRollDice(p);
  }

  private executeRollDice(roller: InternalPlayer) {
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    const total = d1 + d2;
    this.lastDiceRoll = {
      d1,
      d2,
      total,
      rolledBy: roller.name,
      timestamp: Date.now(),
    };
    this.turnStep = 'CAPTAIN_ACTIONS';
    this.emitAudio('dice');

    if (total === 7) {
      const kx = (Math.random() - 0.5) * 32;
      const kz = (Math.random() - 0.5) * 32;
      this.kraken = { active: true, x: kx, z: kz, timer: 8.5, maxDuration: 8.5 };
      this.emitAudio('kraken');
      this.broadcastHaptics([180, 60, 220]);
      this.emitVfx({
        id: `kraken7-${Date.now()}`,
        kind: 'kraken_erupt',
        fromX: kx,
        fromY: 0,
        fromZ: kz,
        toX: kx,
        toY: 4,
        toZ: kz,
        labelHe: 'הוטל 7! הקראקן תוקף!',
        color: '#e879f9',
      });
      for (const shp of this.ships.values()) {
        if (shp.sinking || shp.invulnerableTimer > 0) continue;
        if (Math.hypot(shp.x - kx, shp.z - kz) < 38) {
          shp.hp = Math.max(5, shp.hp - 18);
        }
      }
      this.addLog(`🐙 ${roller.name} הטיל 7 (${d1}+${d2})! הקראקן התעורר בלב הארכיפלג!`, 'chaos');
      this.broadcastSnapshot();
      return;
    }

    const matched = this.islands.filter((isl) => isl.diceToken === total);
    let yieldedCount = 0;

    for (const isl of matched) {
      isl.beaconTimer = 4.5;
      if (!isl.ownerId) continue;
      const owner = this.players.get(isl.ownerId);
      if (!owner) continue;

      yieldedCount++;
      const mult = 1 + isl.upgrades.portLevel;
      const totalYield = 22 * mult;
      if (isl.blockadedBy && isl.blockadedBy !== isl.ownerId) {
        const blockader = this.players.get(isl.blockadedBy);
        const half = Math.round(totalYield * 0.5);
        owner.resources[isl.resourceType] += half;
        if (blockader) blockader.resources[isl.resourceType] += half;
      } else {
        owner.resources[isl.resourceType] += totalYield;
      }

      // Unique Island Powers on dice activation
      if (isl.powerId === 'sea_customs') {
        owner.resources.gold += 8;
      } else if (isl.powerId === 'mystery_card') {
        this.drawCardForPlayer(owner);
        owner.handCount = owner.hand.length;
        this.sendPrivateState(owner);
      } else if (isl.powerId === 'free_shipyard') {
        const ownShip = this.ships.get(owner.id);
        if (ownShip && !ownShip.sinking) {
          ownShip.hp = Math.min(ownShip.maxHp, ownShip.hp + 15);
        }
      }
    }

    if (yieldedCount > 0) {
      this.emitAudio('coin');
    }

    const matchedNames = matched.map((m) => m.name).join(', ');
    this.addLog(
      `🎲 ${roller.name} הטיל ${total} (${d1}+${d2})! ${
        matched.length > 0 ? `איי ${matchedNames} האירו והפיקו משאבים!` : 'אף אי לא תאם הפעם.'
      }`,
      'info'
    );
    this.broadcastSnapshot();
  }

  public endTurn(socketId: string) {
    if (this.phase !== 'PLAYING' || this.paused) return;
    const p = this.getPlayerBySocket(socketId);
    if (!p || p.id !== this.turnPlayerId) return;
    this.advanceTurn();
  }

  private isPlayersTurn(p: InternalPlayer): boolean {
    if (this.paused) {
      if (p.socketId) this.io.to(p.socketId).emit('room:error', 'המשחק מושהה כרגע.');
      return false;
    }
    if (this.phase === 'LOBBY') return true;
    if (this.phase !== 'PLAYING') return false;
    if (this.turnPlayerId && p.id !== this.turnPlayerId) {
      const active = this.players.get(this.turnPlayerId);
      if (p.socketId) {
        this.io.to(p.socketId).emit('room:error', `המתן לתורך — כעת תורו של ${active?.name ?? 'קפטן אחר'}.`);
      }
      return false;
    }
    if (this.turnStep === 'ROLL_DICE') {
      if (p.socketId) {
        this.io.to(p.socketId).emit('room:error', 'שלב 1: הטל קוביות (2d6) לפני ביצוע פעולות!');
      }
      return false;
    }
    return true;
  }

  private advanceTurn() {
    const ids = Array.from(this.players.keys());
    if (ids.length === 0) return;

    const currentIdx = this.turnPlayerId ? ids.indexOf(this.turnPlayerId) : -1;
    const nextIdx = (currentIdx + 1) % ids.length;
    const nextId = ids[nextIdx];
    const nextPlayer = this.players.get(nextId);

    this.turnPlayerId = nextId;
    this.turnStep = 'ROLL_DICE';
    this.turnTimer = TURN_DURATION_SEC;
    this.turnNumber += 1;
    this.turnActions = { moved: false, builtOrTraded: false, fired: false };
    this.turnsTakenInRound += 1;

    if (this.turnsTakenInRound >= ids.length) {
      this.turnsTakenInRound = 0;
      this.cycleNumber += 1;
      this.runResourceCycle();
    }

    if (nextPlayer) {
      this.emitAudio('bell');
      if (nextPlayer.socketId) {
        this.io.to(nextPlayer.socketId).emit('haptic:pulse', [80, 40, 120]);
      }
      this.addLog(`🎯 תור #${this.turnNumber}: כעת תורו של ${nextPlayer.name}! (שלב 1: הטלת קוביות)`, 'info');
    }
    this.broadcastSnapshot();
  }

  // === Ship Actions ===
  public setWaypoint(socketId: string, wp: Vec2) {
    const p = this.getPlayerBySocket(socketId);
    if (!p || !this.isPlayersTurn(p)) return;
    const ship = this.ships.get(p.id);
    if (!ship || ship.sinking || ship.stormHijackTimer > 0) return;

    const clampedX = Math.max(-WORLD_RADIUS, Math.min(WORLD_RADIUS, wp.x));
    const clampedZ = Math.max(-WORLD_RADIUS, Math.min(WORLD_RADIUS, wp.z));
    ship.targetWaypoint = { x: clampedX, z: clampedZ };
    ship.anchored = false;
    if (this.phase === 'PLAYING') this.turnActions.moved = true;
  }

  public toggleAnchor(socketId: string) {
    const p = this.getPlayerBySocket(socketId);
    if (!p || !this.isPlayersTurn(p)) return;
    const ship = this.ships.get(p.id);
    if (!ship || ship.sinking) return;
    ship.anchored = !ship.anchored;
    if (ship.anchored) ship.targetWaypoint = null;
  }

  public triggerSprint(socketId: string) {
    const p = this.getPlayerBySocket(socketId);
    if (!p || !this.isPlayersTurn(p)) return;
    const ship = this.ships.get(p.id);
    if (!ship || ship.sinking || ship.sprintTimer > 0) return;
    if (this.phase === 'PLAYING' && p.resources.rum < 5) {
      if (p.socketId) this.io.to(p.socketId).emit('room:error', 'אין מספיק רום להאצה (נדרש 5 רום)!');
      return;
    }
    if (this.phase === 'PLAYING') {
      p.resources.rum -= 5;
      this.turnActions.moved = true;
    }
    ship.sprintTimer = 4.5;
    ship.anchored = false;
    if (p.socketId) this.io.to(p.socketId).emit('haptic:pulse', [50, 30, 90]);
  }

  public fireBroadside(socketId: string, side: 'auto' | 'port' | 'starboard') {
    const p = this.getPlayerBySocket(socketId);
    if (!p || !this.isPlayersTurn(p)) return;
    if (this.phase === 'PLAYING') this.turnActions.fired = true;
    this.executeBroadsideForPlayer(p, side);
  }

  private executeBroadsideForPlayer(attacker: InternalPlayer, side: 'auto' | 'port' | 'starboard') {
    if (this.phase === 'INTERRUPT_BULLET_TIME' || this.phase === 'VICTORY') return;
    const ship = this.ships.get(attacker.id);
    if (!ship || ship.sinking || ship.broadsideCooldown > 0) return;

    ship.broadsideCooldown = 2.1;
    const rightX = Math.cos(ship.yaw);
    const rightZ = -Math.sin(ship.yaw);

    // Find nearest hostile ship within 42u
    let bestTargetShip: ShipState | null = null;
    let bestShipDist = 42;
    for (const other of this.ships.values()) {
      if (other.playerId === attacker.id || other.sinking) continue;
      const d = Math.hypot(other.x - ship.x, other.z - ship.z);
      if (d < bestShipDist) {
        bestShipDist = d;
        bestTargetShip = other;
      }
    }

    // Or nearest enemy walled island within 40u
    let bestTargetIsland: IslandState | null = null;
    if (!bestTargetShip && this.phase === 'PLAYING') {
      let bestIslDist = 40;
      for (const isl of this.islands) {
        if (!isl.ownerId || isl.ownerId === attacker.id) continue;
        const d = Math.hypot(isl.x - ship.x, isl.z - ship.z) - isl.radius;
        if (d < bestIslDist) {
          bestIslDist = d;
          bestTargetIsland = isl;
        }
      }
    }

    const fireSideNum =
      side === 'port'
        ? -1
        : side === 'starboard'
          ? 1
          : bestTargetShip
            ? (bestTargetShip.x - ship.x) * rightX + (bestTargetShip.z - ship.z) * rightZ >= 0
              ? 1
              : -1
            : 1;

    const fromX = ship.x + rightX * fireSideNum * 1.8;
    const fromZ = ship.z + rightZ * fireSideNum * 1.8;

    this.emitAudio('cannon');
    if (attacker.socketId) this.io.to(attacker.socketId).emit('haptic:pulse', [70, 30, 40]);

    if (bestTargetShip) {
      const victim = this.players.get(bestTargetShip.playerId);

      // Trigger 7-second Bullet-Time Munchkin Interrupt on fresh PvP battle eruption!
      if (this.phase === 'PLAYING' && victim && this.canTriggerPairInterrupt(attacker.id, victim.id)) {
        this.triggerBulletTimeInterrupt({
          context: 'combat',
          headlineHe: HE_STRINGS.BULLET_TIME_TITLE,
          subtitleHe: `${attacker.name} פותח באש תותחים על ${victim.name}!`,
          initiatorId: attacker.id,
          targetId: victim.id,
          focusX: (ship.x + bestTargetShip.x) * 0.5,
          focusZ: (ship.z + bestTargetShip.z) * 0.5,
        });
      }

      const dmgInfo = this.computeBroadsideDamage(attacker, ship, bestTargetShip);
      if (this.phase === 'PLAYING' && bestTargetShip.invulnerableTimer <= 0) {
        bestTargetShip.hp = Math.max(0, bestTargetShip.hp - dmgInfo.damage);
      }

      this.emitVfx({
        id: `vfx-${Date.now()}-${Math.random()}`,
        kind: 'broadside',
        fromX,
        fromY: 1.5,
        fromZ,
        toX: bestTargetShip.x,
        toY: 1.4,
        toZ: bestTargetShip.z,
        count: 4,
        hit: true,
        damage: dmgInfo.damage,
        isCrit: dmgInfo.isCrit,
        shipId: ship.id,
        side: fireSideNum,
      });

      if (victim?.socketId) {
        this.io.to(victim.socketId).emit('haptic:pulse', dmgInfo.isCrit ? [180, 50, 180] : [110]);
      }

      if (this.phase === 'PLAYING' && bestTargetShip.hp <= 0 && !bestTargetShip.sinking && victim) {
        this.handleShipSunk(attacker, victim, bestTargetShip);
      }
    } else if (bestTargetIsland) {
      // Assaulting an enemy island (triggers Siege Bullet-Time if walled!)
      if (
        bestTargetIsland.wallHp > 0 &&
        this.canTriggerPairInterrupt(attacker.id, bestTargetIsland.id)
      ) {
        this.triggerBulletTimeInterrupt({
          context: 'siege',
          headlineHe: 'מצור על מבצר!',
          subtitleHe: `${attacker.name} תוקף את חומות ${bestTargetIsland.name}!`,
          initiatorId: attacker.id,
          targetId: bestTargetIsland.ownerId ?? undefined,
          focusX: bestTargetIsland.x,
          focusZ: bestTargetIsland.z,
        });
      }

      const dmg = 26;
      if (bestTargetIsland.wallHp > 0) {
        bestTargetIsland.wallHp = Math.max(0, bestTargetIsland.wallHp - dmg);
        this.emitVfx({
          id: `vfx-${Date.now()}-${Math.random()}`,
          kind: 'broadside',
          fromX,
          fromY: 1.5,
          fromZ,
          toX: bestTargetIsland.x,
          toY: 2.2,
          toZ: bestTargetIsland.z,
          count: 4,
          hit: true,
          damage: dmg,
          labelHe: bestTargetIsland.wallHp > 0 ? HE_STRINGS.COMBAT_BLOCKED : 'החומה נפרצה!',
          color: '#cbd5e1',
          shipId: ship.id,
          side: fireSideNum,
        });
        if (bestTargetIsland.wallHp <= 0) {
          bestTargetIsland.upgrades.wallLevel = 0;
          this.addLog(`${attacker.name} פרץ את חומת האבן של ${bestTargetIsland.name}!`, 'combat');
        }
      } else {
        // Unwalled enemy island: weakens capture faster
        bestTargetIsland.captureProgress = Math.min(100, bestTargetIsland.captureProgress + 35);
        bestTargetIsland.capturingPlayerId = attacker.id;
        this.emitVfx({
          id: `vfx-${Date.now()}-${Math.random()}`,
          kind: 'broadside',
          fromX,
          fromY: 1.5,
          fromZ,
          toX: bestTargetIsland.x,
          toY: 2.2,
          toZ: bestTargetIsland.z,
          count: 3,
          hit: true,
          damage: 20,
          shipId: ship.id,
          side: fireSideNum,
        });
      }
    } else {
      // Practice / warning shot into open water (spectacular water geyser splashes!)
      const toX = fromX + rightX * fireSideNum * 22;
      const toZ = fromZ + rightZ * fireSideNum * 22;
      this.emitVfx({
        id: `vfx-${Date.now()}-${Math.random()}`,
        kind: 'broadside',
        fromX,
        fromY: 1.5,
        fromZ,
        toX,
        toY: 0.2,
        toZ,
        count: 3,
        hit: false,
        shipId: ship.id,
        side: fireSideNum,
      });
    }
  }

  private computeBroadsideDamage(
    attacker: InternalPlayer,
    attackerShip: ShipState,
    victimShip: ShipState
  ): { damage: number; isCrit: boolean } {
    let base = 22;
    if (this.expansions.captainsEnabled && attacker.captainId === 'iron_admiral') {
      base *= 1.15;
    }
    if (attackerShip.rumBoostTimer > 0) base *= 1.45;
    if (attackerShip.wetGunpowderTimer > 0) base *= 0.5;
    if (attackerShip.cursedTimer > 0) base *= 0.7;

    const critChance =
      this.expansions.captainsEnabled && attacker.captainId === 'arch_pirate' ? 0.42 : 0.22;
    const isCrit = Math.random() < critChance;
    if (isCrit) base *= 1.55;

    if (victimShip.shieldTimer > 0) base *= 0.3;

    return { damage: Math.max(5, Math.round(base)), isCrit };
  }

  private handleShipSunk(killer: InternalPlayer, victim: InternalPlayer, victimShip: ShipState) {
    victimShip.sinking = true;
    victimShip.sinkProgress = 0;
    victimShip.respawnTimer = 5.5;
    victimShip.targetWaypoint = null;

    killer.kills += 1;
    this.emitAudio('explosion');
    this.emitVfx({
      id: `sunk-${Date.now()}`,
      kind: 'sunk',
      fromX: victimShip.x,
      fromY: 2,
      fromZ: victimShip.z,
      toX: victimShip.x,
      toY: 3,
      toZ: victimShip.z,
      labelHe: `${victim.name} ${HE_STRINGS.COMBAT_SUNK}`,
      color: '#f87171',
    });

    // Drop bobbing 3D Loot Crate(s)
    const crateCount =
      this.expansions.captainsEnabled && killer.captainId === 'arch_pirate' ? 2 : 1;
    for (let i = 0; i < crateCount; i++) {
      this.lootCrates.push({
        id: `crate-${Date.now()}-${i}-${Math.random()}`,
        x: victimShip.x + (i === 0 ? 0 : 3.5),
        z: victimShip.z + (i === 0 ? 0 : -2.5),
        gold: 30,
        rum: 15,
        wood: 20,
        createdAt: this.elapsed,
      });
    }

    this.addLog(`${killer.name} הטביע את ספינתו של ${victim.name} (+1 תהילה)!`, 'combat');
    this.recomputeTitlesAndInfamy();
  }

  // === Island Construction (Ikariam-Style) ===
  public upgradeIsland(socketId: string, islandId: string, upgrade: 'wall' | 'tower' | 'port') {
    if (this.phase !== 'PLAYING') return;
    const p = this.getPlayerBySocket(socketId);
    if (!p || !this.isPlayersTurn(p)) return;
    const isl = this.islands.find((i) => i.id === islandId);
    if (!isl || isl.ownerId !== p.id) {
      if (p.socketId) this.io.to(p.socketId).emit('room:error', 'ניתן לשדרג רק איים שבשליטתך!');
      return;
    }

    const currentLvl =
      upgrade === 'wall'
        ? isl.upgrades.wallLevel
        : upgrade === 'tower'
          ? isl.upgrades.towerLevel
          : isl.upgrades.portLevel;
    if (currentLvl >= 2) {
      if (p.socketId) this.io.to(p.socketId).emit('room:error', 'השדרוג כבר ברמה המקסימלית!');
      return;
    }

    let discount = this.expansions.captainsEnabled && p.captainId === 'port_queen' ? 0.75 : 1.0;
    if (upgrade === 'tower' && isl.powerId === 'cheap_cannon') discount *= 0.7;
    if (upgrade === 'port' && isl.powerId === 'free_shipyard') discount *= 0.75;
    const rawCost = UPGRADE_COSTS[upgrade];
    const cost: Resources = {
      wood: Math.round(rawCost.wood * discount),
      iron: Math.round(rawCost.iron * discount),
      rum: Math.round(rawCost.rum * discount),
      gold: Math.round(rawCost.gold * discount),
    };

    if (
      p.resources.wood < cost.wood ||
      p.resources.iron < cost.iron ||
      p.resources.rum < cost.rum ||
      p.resources.gold < cost.gold
    ) {
      if (p.socketId) this.io.to(p.socketId).emit('room:error', 'אין מספיק משאבים לשדרוג זה!');
      return;
    }

    p.resources.wood -= cost.wood;
    p.resources.iron -= cost.iron;
    p.resources.rum -= cost.rum;
    p.resources.gold -= cost.gold;
    p.upgradesBuilt += 1;
    this.turnActions.builtOrTraded = true;

    let labelHe: string = HE_STRINGS.UPGRADE_PORT;
    if (upgrade === 'wall') {
      isl.upgrades.wallLevel += 1;
      const baseWall = isl.upgrades.wallLevel === 2 ? 180 : 100;
      isl.maxWallHp = isl.powerId === 'storm_shield' ? Math.round(baseWall * 1.35) : baseWall;
      isl.wallHp = isl.maxWallHp;
      labelHe = HE_STRINGS.UPGRADE_WALL;
    } else if (upgrade === 'tower') {
      isl.upgrades.towerLevel += 1;
      labelHe = HE_STRINGS.UPGRADE_TOWER;
    } else {
      isl.upgrades.portLevel += 1;
      labelHe = HE_STRINGS.UPGRADE_PORT;
    }

    this.emitAudio('build');
    if (p.socketId) this.io.to(p.socketId).emit('haptic:pulse', [60, 40, 80]);
    this.emitVfx({
      id: `build-${Date.now()}`,
      kind: 'build_dust',
      fromX: isl.x,
      fromY: 1,
      fromZ: isl.z,
      toX: isl.x,
      toY: 3,
      toZ: isl.z,
      labelHe,
      color: '#34d399',
    });
    this.addLog(`${p.name} בנה ${labelHe} באי ${isl.name}!`, 'build');
    this.recomputeTitlesAndInfamy();
    this.broadcastSnapshot();
  }

  // === Tortuga Trading ===
  public proposeTrade(
    socketId: string,
    toPlayerId: string,
    offer: Partial<Resources>,
    request: Partial<Resources>
  ) {
    if (this.phase !== 'PLAYING') return;
    const from = this.getPlayerBySocket(socketId);
    const to = this.players.get(toPlayerId);
    if (!from || !to || from.id === to.id) return;
    if (!this.isPlayersTurn(from)) return;

    const cleanOffer = this.sanitizeResourceBundle(offer);
    const cleanRequest = this.sanitizeResourceBundle(request);
    if (!this.hasResources(from, cleanOffer)) {
      if (from.socketId) this.io.to(from.socketId).emit('room:error', 'אין לך מספיק משאבים להצעה זו.');
      return;
    }

    const trade: TradeOfferState = {
      id: `tr-${Date.now().toString(36)}`,
      fromPlayerId: from.id,
      fromPlayerName: from.name,
      toPlayerId: to.id,
      toPlayerName: to.name,
      offer: cleanOffer,
      request: cleanRequest,
      createdAt: this.elapsed,
    };
    this.pendingTrades.set(trade.id, trade);
    this.turnActions.builtOrTraded = true;
    this.sendPrivateState(to);
    if (to.socketId) this.io.to(to.socketId).emit('haptic:pulse', [80, 40, 80]);
    this.addLog(`${from.name} שלח הצעת סחר בטורטוגה אל ${to.name}.`, 'info');

    // Bots evaluate trades automatically after 1.5s
    if (to.isBot) {
      setTimeout(() => this.finalizeTrade(trade.id, true, to), 1400);
    }
  }

  public respondTrade(socketId: string, tradeId: string, accept: boolean) {
    const responder = this.getPlayerBySocket(socketId);
    if (!responder) return;
    this.finalizeTrade(tradeId, accept, responder);
  }

  private finalizeTrade(tradeId: string, accept: boolean, responder: InternalPlayer) {
    const trade = this.pendingTrades.get(tradeId);
    if (!trade || trade.toPlayerId !== responder.id) return;
    this.pendingTrades.delete(tradeId);
    this.sendPrivateState(responder);

    const from = this.players.get(trade.fromPlayerId);
    if (!from) return;

    if (!accept) {
      this.addLog(`${responder.name} דחה את עסקת הסחר של ${from.name}.`, 'info');
      return;
    }

    if (!this.hasResources(from, trade.offer) || !this.hasResources(responder, trade.request)) {
      return;
    }

    // Trigger 7s Bullet-Time Interrupt so rivals can sabotage the trade (e.g. Barrel Swap / Royal Tax)!
    this.triggerBulletTimeInterrupt({
      context: 'trade',
      headlineHe: 'עסקת סחר בטורטוגה!',
      subtitleHe: `${from.name} ו-${responder.name} סוגרים עסקה — מישהו מתערב?!`,
      initiatorId: from.id,
      targetId: responder.id,
      focusX: 0,
      focusZ: 0,
      pendingTrade: trade,
    });
  }

  // === 7-Second Bullet-Time Munchkin Interrupt Stack ===
  private canTriggerPairInterrupt(a: string, b: string): boolean {
    const key = [a, b].sort().join(':');
    const last = this.pairInterruptCooldowns.get(key) ?? -999;
    if (this.elapsed - last < 22) return false;
    this.pairInterruptCooldowns.set(key, this.elapsed);
    return true;
  }

  private triggerBulletTimeInterrupt(params: {
    context: CardTriggerContext;
    headlineHe: string;
    subtitleHe: string;
    initiatorId: string;
    targetId?: string;
    focusX: number;
    focusZ: number;
    pendingTrade?: TradeOfferState;
  }) {
    if (this.phase !== 'PLAYING') return;
    this.phase = 'INTERRUPT_BULLET_TIME';
    this.timeScale = 0.15;
    this.interrupt = {
      id: `int-${Date.now()}`,
      context: params.context,
      headlineHe: params.headlineHe,
      subtitleHe: params.subtitleHe,
      initiatorId: params.initiatorId,
      targetId: params.targetId,
      focusX: params.focusX,
      focusZ: params.focusZ,
      timeRemaining: INTERRUPT_INITIAL_SEC,
      maxTime: INTERRUPT_INITIAL_SEC,
      stack: [],
      passedPlayerIds: [],
      pendingTrade: params.pendingTrade,
    };
    this.emitAudio('bullet_time');
    this.broadcastHaptics([120, 60, 120, 60, 200]);
    this.addLog(`⚡ ${params.headlineHe} — ${params.subtitleHe}`, 'chaos');
    this.broadcastSnapshot();
  }

  public playChaosCard(socketId: string, instanceId: string, targetPlayerId?: string) {
    const p = this.getPlayerBySocket(socketId);
    if (!p) return;
    this.executePlayCard(p, instanceId, targetPlayerId);
  }

  private executePlayCard(player: InternalPlayer, instanceId: string, targetPlayerId?: string) {
    if (this.phase !== 'PLAYING' && this.phase !== 'INTERRUPT_BULLET_TIME') return;
    const cardIdx = player.hand.findIndex((c) => c.instanceId === instanceId);
    if (cardIdx === -1) return;

    const cardInst = player.hand[cardIdx];
    const def = CHAOS_CARDS[cardInst.cardId];
    if (!def) return;

    // Remove card from hand
    player.hand.splice(cardIdx, 1);
    player.handCount = player.hand.length;
    this.sendPrivateState(player);

    // Pick sensible default rival target if omitted
    const resolvedTarget =
      (targetPlayerId ? this.players.get(targetPlayerId) : undefined) ??
      Array.from(this.players.values()).find((o) => o.id !== player.id);

    this.emitAudio('card');
    this.broadcastHaptics([90, 40, 140]);

    if (this.phase === 'INTERRUPT_BULLET_TIME' && this.interrupt) {
      // Push onto LIFO Interrupt Stack and reset countdown to 4.0s!
      this.interrupt.stack.push({
        id: `stk-${Date.now()}-${Math.random()}`,
        playerId: player.id,
        playerName: player.name,
        playerColor: player.factionColor,
        cardId: def.id,
        targetPlayerId: resolvedTarget?.id,
        targetPlayerName: resolvedTarget?.name,
        timestamp: this.elapsed,
      });
      this.interrupt.timeRemaining =
        this.interrupt.stack.length >= 5 ? 1.5 : INTERRUPT_RESET_SEC;
      this.interrupt.maxTime = INTERRUPT_RESET_SEC;
      this.interrupt.passedPlayerIds = [];
      this.addLog(
        `🃏 ${player.name} משליך "${def.nameHe}" לערימת ההתערבות! (${this.interrupt.timeRemaining.toFixed(0)} שניות לתגובה)`,
        'chaos'
      );
      this.broadcastSnapshot();
    } else {
      // Direct proactive play during live gameplay (opens a short 4s counter window or applies immediately)
      this.applyChaosCardEffect(player, def.id, resolvedTarget);
      this.broadcastSnapshot();
    }
  }

  public passInterrupt(socketId: string) {
    if (this.phase !== 'INTERRUPT_BULLET_TIME' || !this.interrupt) return;
    const p = this.getPlayerBySocket(socketId);
    if (!p) return;
    if (!this.interrupt.passedPlayerIds.includes(p.id)) {
      this.interrupt.passedPlayerIds.push(p.id);
    }
    const humanCount = Array.from(this.players.values()).filter((pl) => !pl.isBot && pl.connected).length;
    if (this.interrupt.passedPlayerIds.length >= Math.max(1, humanCount)) {
      this.interrupt.timeRemaining = Math.min(this.interrupt.timeRemaining, 0.35);
    }
    this.broadcastSnapshot();
  }

  private resolveInterruptStack() {
    if (!this.interrupt) return;
    const intr = this.interrupt;
    let tradeSabotagedByBarrelSwap = false;

    // Resolve LIFO (Last In, First Out!)
    for (let i = intr.stack.length - 1; i >= 0; i--) {
      const entry = intr.stack[i];
      const caster = this.players.get(entry.playerId);
      const target = entry.targetPlayerId ? this.players.get(entry.targetPlayerId) : undefined;
      if (!caster) continue;
      if (entry.cardId === 'barrel_swap') {
        tradeSabotagedByBarrelSwap = true;
      }
      this.applyChaosCardEffect(caster, entry.cardId, target, {
        focusX: intr.focusX,
        focusZ: intr.focusZ,
      });
    }

    // Complete pending Tortuga trade (unless sabotaged by Barrel Swap!)
    if (intr.pendingTrade) {
      const tr = intr.pendingTrade;
      const from = this.players.get(tr.fromPlayerId);
      const to = this.players.get(tr.toPlayerId);
      if (from && to && this.hasResources(from, tr.offer) && this.hasResources(to, tr.request)) {
        this.transferResources(from, to, tr.offer, tradeSabotagedByBarrelSwap);
        this.transferResources(to, from, tr.request, tradeSabotagedByBarrelSwap);
        this.emitAudio('coin');
        this.addLog(
          tradeSabotagedByBarrelSwap
            ? `🛢️ חילופי חביות! הזהב בעסקת ${from.name} ו-${to.name} הפך לחול ריק!`
            : `🤝 עסקת טורטוגה הושלמה בין ${from.name} ל-${to.name}!`,
          tradeSabotagedByBarrelSwap ? 'chaos' : 'info'
        );
      }
    }

    this.interrupt = null;
    this.phase = this.winnerId ? 'VICTORY' : 'PLAYING';
    this.timeScale = 1.0;
    this.recomputeTitlesAndInfamy();
    this.broadcastSnapshot();
  }

  private applyChaosCardEffect(
    caster: InternalPlayer,
    cardId: ChaosCardId,
    target?: InternalPlayer,
    focus?: { focusX: number; focusZ: number }
  ) {
    const casterShip = this.ships.get(caster.id);
    const targetShip = target ? this.ships.get(target.id) : undefined;
    const powerMult = this.expansions.captainsEnabled && caster.captainId === 'sea_witch' ? 1.25 : 1.0;

    switch (cardId) {
      case 'wet_gunpowder':
        if (targetShip && target) {
          targetShip.wetGunpowderTimer = 15 * powerMult;
          this.addLog(`💧 ${caster.name} הרטיב את אבק השריפה של ${target.name}!`, 'chaos');
        }
        break;

      case 'rum_reinforcement':
        if (casterShip) {
          casterShip.rumBoostTimer = 14 * powerMult;
          casterShip.hp = Math.min(casterShip.maxHp, casterShip.hp + Math.round(25 * powerMult));
          this.addLog(`🥃 ${caster.name} חילק תגבורת רום (+45% עוצמה וריפוי)!`, 'chaos');
        }
        break;

      case 'tailwind':
        if (casterShip) {
          casterShip.tailwindTimer = 10 * powerMult;
          casterShip.anchored = false;
          this.addLog(`💨 ${caster.name} תפס רוח גבית אדירה!`, 'chaos');
        }
        break;

      case 'royal_tax': {
        const richest = Array.from(this.players.values())
          .filter((p) => p.id !== caster.id)
          .sort((a, b) => b.resources.gold - a.resources.gold)[0];
        if (richest) {
          const stolenGold = Math.min(richest.resources.gold, Math.round(25 * powerMult));
          const stolenWood = Math.min(richest.resources.wood, Math.round(15 * powerMult));
          richest.resources.gold -= stolenGold;
          richest.resources.wood -= stolenWood;
          caster.resources.gold += stolenGold;
          caster.resources.wood += stolenWood;
          this.emitAudio('coin');
          this.addLog(`👑 ${caster.name} גבה מס מלכותי מ-${richest.name} (${stolenGold} זהב)!`, 'chaos');
        }
        break;
      }

      case 'smuggler_ambush':
        if (targetShip && target && !targetShip.sinking) {
          const dmg = Math.round(28 * powerMult);
          targetShip.hp = Math.max(0, targetShip.hp - dmg);
          this.emitVfx({
            id: `ambush-${Date.now()}`,
            kind: 'explosion',
            fromX: targetShip.x,
            fromY: 1,
            fromZ: targetShip.z,
            toX: targetShip.x,
            toY: 2,
            toZ: targetShip.z,
            damage: dmg,
            isCrit: true,
            labelHe: `מארב! -${dmg}`,
            color: '#f97316',
          });
          this.addLog(`💥 מארב מבריחים של ${caster.name} פגע ב-${target.name} (-${dmg})!`, 'chaos');
          if (targetShip.hp <= 0) this.handleShipSunk(caster, target, targetShip);
        }
        break;

      case 'neptune_blessing':
        if (casterShip) {
          casterShip.shieldTimer = 12 * powerMult;
          casterShip.hp = Math.min(casterShip.maxHp, casterShip.hp + Math.round(20 * powerMult));
          this.addLog(`🔱 ברכת נפטון עוטפת את ספינתו של ${caster.name}!`, 'chaos');
        }
        break;

      case 'hungry_kraken': {
        const kx = focus?.focusX ?? targetShip?.x ?? 0;
        const kz = focus?.focusZ ?? targetShip?.z ?? 0;
        this.kraken = { active: true, x: kx, z: kz, timer: 8.5, maxDuration: 8.5 };
        this.emitAudio('kraken');
        this.broadcastHaptics([220, 80, 220, 80, 300]);
        this.emitVfx({
          id: `kraken-${Date.now()}`,
          kind: 'kraken_erupt',
          fromX: kx,
          fromY: 0,
          fromZ: kz,
          toX: kx,
          toY: 4,
          toZ: kz,
          labelHe: HE_STRINGS.KRAKEN_AWAKENS,
          color: '#e879f9',
        });
        const dmg = Math.round(32 * powerMult);
        for (const shp of this.ships.values()) {
          if (shp.sinking) continue;
          if (Math.hypot(shp.x - kx, shp.z - kz) < 34) {
            shp.hp = Math.max(0, shp.hp - dmg);
            const pl = this.players.get(shp.playerId);
            if (shp.hp <= 0 && pl && pl.id !== caster.id) {
              this.handleShipSunk(caster, pl, shp);
            }
          }
        }
        this.addLog(`🐙 ${caster.name} זימן קראקן רעב! זרועות ענק הכו בכל הספינות באזור!`, 'chaos');
        break;
      }

      case 'sea_sickness':
        if (targetShip && target) {
          targetShip.cursedTimer = 20 * powerMult;
          this.addLog(`🤢 ${caster.name} הטיל מחלת ים על ${target.name}!`, 'chaos');
        }
        break;

      case 'barrel_swap':
        if (target) {
          const stolen = Math.min(target.resources.gold, Math.round(20 * powerMult));
          target.resources.gold -= stolen;
          caster.resources.gold += stolen;
          this.addLog(`🛢️ ${caster.name} החליף חביות וגנב ${stolen} זהב מ-${target.name}!`, 'chaos');
        }
        break;

      case 'fake_treasure_map':
        if (targetShip && target) {
          targetShip.stormHijackTimer = 8 * powerMult;
          targetShip.anchored = false;
          // Steer straight out to storm edge
          const ang = Math.atan2(targetShip.z, targetShip.x);
          targetShip.targetWaypoint = {
            x: Math.cos(ang) * WORLD_RADIUS,
            z: Math.sin(ang) * WORLD_RADIUS,
          };
          this.addLog(`🗺️ מפת אוצר מזויפת של ${caster.name} שלחה את ${target.name} ישר לסערה!`, 'chaos');
        }
        break;
    }
  }

  // === Main 20Hz Simulation Tick ===
  private tick(rawDt: number) {
    if (this.paused) {
      this.snapshotCounter++;
      this.broadcastSnapshot();
      return;
    }

    if (this.phase === 'INTERRUPT_BULLET_TIME' && this.interrupt) {
      this.interrupt.timeRemaining -= rawDt;
      // Bots may play a chaos card during Bullet-Time!
      if (this.interrupt.stack.length < 2 && Math.random() < 0.025) {
        const bot = Array.from(this.players.values()).find((p) => p.isBot && p.hand.length > 0);
        if (bot) {
          this.executePlayCard(bot, bot.hand[0].instanceId);
        }
      }
      if (this.interrupt.timeRemaining <= 0) {
        this.resolveInterruptStack();
      }
    }

    const dt = rawDt * this.timeScale;
    this.elapsed += dt;

    // Gentle wind drift & Day-to-Dusk cycle
    this.wind.angle += dt * 0.022;
    this.duskFactor = (Math.sin(this.elapsed * 0.035 - Math.PI / 2) + 1) * 0.44;

    if (this.kraken.active) {
      this.kraken.timer -= dt;
      if (this.kraken.timer <= 0) this.kraken.active = false;
    }

    for (const isl of this.islands) {
      if (isl.beaconTimer > 0) {
        isl.beaconTimer = Math.max(0, isl.beaconTimer - dt);
      }
    }

    // Active Captain Turn Timer (during PLAYING)
    if (this.phase === 'PLAYING') {
      this.turnTimer -= dt;
      this.cycleTimer = this.turnTimer;
      if (this.turnTimer <= 0) {
        this.advanceTurn();
      }
    }

    this.updateShips(dt);
    if (this.phase === 'PLAYING') {
      this.updateIslandsAndTowers(dt);
      this.updateBots(dt);
    }

    // Broadcast authoritative snapshot at 20Hz
    this.snapshotCounter++;
    this.broadcastSnapshot();
  }

  private runResourceCycle() {
    this.emitAudio('coin');
    this.wind.angle = (this.wind.angle + 0.8 + Math.random() * 0.9) % (Math.PI * 2);

    // Base stipend + Captain bonus + Card draw
    for (const p of this.players.values()) {
      p.resources.wood += 15;
      p.resources.iron += 10;
      p.resources.rum += 10;
      p.resources.gold +=
        15 + (this.expansions.captainsEnabled && p.captainId === 'port_queen' ? 15 : 0);
      this.drawCardForPlayer(p);
      p.handCount = p.hand.length;
      this.sendPrivateState(p);
    }

    // Island yields (Port upgrades multiply output; Blockades siphon 50%!)
    for (const isl of this.islands) {
      if (!isl.ownerId) continue;
      const owner = this.players.get(isl.ownerId);
      if (!owner) continue;
      const mult = 1 + isl.upgrades.portLevel; // 1x, 2x, 3x
      const totalYield = 24 * mult;

      if (isl.blockadedBy && isl.blockadedBy !== isl.ownerId) {
        const blockader = this.players.get(isl.blockadedBy);
        const half = Math.round(totalYield * 0.5);
        owner.resources[isl.resourceType] += half;
        if (blockader) blockader.resources[isl.resourceType] += half;
      } else {
        owner.resources[isl.resourceType] += totalYield;
      }
    }

    this.addLog(`⚓ מחזור #${this.cycleNumber}: משאבי האיים חולקו, הרוח הסתובבה ונשלף קלף כאוס!`, 'info');
  }

  private updateShips(dt: number) {
    for (const ship of this.ships.values()) {
      const player = this.players.get(ship.playerId);
      if (!player) continue;

      if (ship.broadsideCooldown > 0) ship.broadsideCooldown = Math.max(0, ship.broadsideCooldown - dt);
      if (ship.invulnerableTimer > 0) ship.invulnerableTimer = Math.max(0, ship.invulnerableTimer - dt);
      if (ship.sprintTimer > 0) ship.sprintTimer = Math.max(0, ship.sprintTimer - dt);
      if (ship.cursedTimer > 0) ship.cursedTimer = Math.max(0, ship.cursedTimer - dt);
      if (ship.shieldTimer > 0) ship.shieldTimer = Math.max(0, ship.shieldTimer - dt);
      if (ship.tailwindTimer > 0) ship.tailwindTimer = Math.max(0, ship.tailwindTimer - dt);
      if (ship.stormHijackTimer > 0) ship.stormHijackTimer = Math.max(0, ship.stormHijackTimer - dt);
      if (ship.wetGunpowderTimer > 0) ship.wetGunpowderTimer = Math.max(0, ship.wetGunpowderTimer - dt);
      if (ship.rumBoostTimer > 0) ship.rumBoostTimer = Math.max(0, ship.rumBoostTimer - dt);

      if (ship.sinking) {
        ship.sinkProgress = Math.min(1, ship.sinkProgress + dt * 0.35);
        ship.respawnTimer -= dt;
        if (ship.respawnTimer <= 0) {
          const ang = Math.random() * Math.PI * 2;
          ship.x = Math.cos(ang) * 76;
          ship.z = Math.sin(ang) * 76;
          ship.hp = ship.maxHp;
          ship.sinking = false;
          ship.sinkProgress = 0;
          ship.invulnerableTimer = 5.0;
          this.addLog(`${player.name} השיק ספינה חדשה באופק!`, 'info');
        }
        continue;
      }

      // During a match, only the active captain's ship sails; everyone else holds position
      const heldOffTurn =
        this.phase === 'PLAYING' && this.turnPlayerId !== null && ship.playerId !== this.turnPlayerId;
      if (ship.anchored || heldOffTurn) {
        ship.speed = Math.max(0, ship.speed - dt * 12);
        continue;
      }

      // Steer smoothly toward waypoint (or idle circular cruise in LOBBY)
      let targetX = ship.targetWaypoint?.x;
      let targetZ = ship.targetWaypoint?.z;

      if (targetX === undefined || targetZ === undefined) {
        if (this.phase === 'LOBBY') {
          // Gentle practice patrol orbit until player taps radar
          const ang = Math.atan2(ship.z, ship.x) + 0.35;
          targetX = Math.cos(ang) * 34;
          targetZ = Math.sin(ang) * 34;
        }
      }

      if (targetX !== undefined && targetZ !== undefined) {
        const dx = targetX - ship.x;
        const dz = targetZ - ship.z;
        const dist = Math.hypot(dx, dz);
        if (ship.targetWaypoint && dist < 3.2) {
          ship.targetWaypoint = null;
        } else {
          const desiredYaw = Math.atan2(dx, dz);
          let diff = desiredYaw - ship.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const turnRate =
            this.expansions.captainsEnabled && player.captainId === 'mad_navigator' ? 2.6 : 1.95;
          ship.yaw += Math.max(-turnRate * dt, Math.min(turnRate * dt, diff * 2.4 * dt));
        }
      }

      const dirX = Math.sin(ship.yaw);
      const dirZ = Math.cos(ship.yaw);
      const windDot = dirX * Math.cos(this.wind.angle) + dirZ * Math.sin(this.wind.angle);
      ship.downwindBoost = windDot > 0.55;

      let targetSpeed = 9.4;
      if (this.expansions.captainsEnabled && player.captainId === 'smuggler') targetSpeed *= 1.2;
      if (ship.downwindBoost) {
        targetSpeed *=
          this.expansions.captainsEnabled && player.captainId === 'mad_navigator' ? 1.45 : 1.25;
      }
      if (ship.sprintTimer > 0) targetSpeed *= 1.38;
      if (ship.tailwindTimer > 0) targetSpeed *= 1.55;
      if (ship.cursedTimer > 0) targetSpeed *= 0.72;

      ship.speed += (targetSpeed - ship.speed) * Math.min(1, dt * 3.0);
      ship.x += dirX * ship.speed * dt;
      ship.z += dirZ * ship.speed * dt;

      // Keep inside archipelago bounds
      const rFromCenter = Math.hypot(ship.x, ship.z);
      if (rFromCenter > WORLD_RADIUS) {
        ship.x = (ship.x / rFromCenter) * WORLD_RADIUS;
        ship.z = (ship.z / rFromCenter) * WORLD_RADIUS;
      }

      // Smooth collision push-out against islands
      for (const isl of this.islands) {
        const dx = ship.x - isl.x;
        const dz = ship.z - isl.z;
        const d = Math.hypot(dx, dz);
        const minDist = isl.radius + 4.4;
        if (d < minDist && d > 0.01) {
          ship.x = isl.x + (dx / d) * minDist;
          ship.z = isl.z + (dz / d) * minDist;
        }
      }

      // Scoop bobbing Loot Crates
      for (let i = this.lootCrates.length - 1; i >= 0; i--) {
        const cr = this.lootCrates[i];
        if (Math.hypot(ship.x - cr.x, ship.z - cr.z) < 5.5) {
          player.resources.gold += cr.gold;
          player.resources.rum += cr.rum;
          player.resources.wood += cr.wood;
          this.emitAudio('coin');
          if (player.socketId) this.io.to(player.socketId).emit('haptic:pulse', [50, 30, 100]);
          this.emitVfx({
            id: `loot-${Date.now()}`,
            kind: 'loot',
            fromX: cr.x,
            fromY: 1,
            fromZ: cr.z,
            toX: cr.x,
            toY: 3,
            toZ: cr.z,
            labelHe: `+${cr.gold} זהב!`,
            color: '#fbbf24',
          });
          this.lootCrates.splice(i, 1);
        }
      }
    }
  }

  private updateIslandsAndTowers(dt: number) {
    for (const isl of this.islands) {
      // Find ships within capture / blockade ring
      const nearbyShips = Array.from(this.ships.values()).filter(
        (s) => !s.sinking && Math.hypot(s.x - isl.x, s.z - isl.z) < isl.radius + 13.5
      );

      if (nearbyShips.length === 1) {
        const shp = nearbyShips[0];
        const pl = this.players.get(shp.playerId);
        if (pl) {
          if (!isl.ownerId) {
            // Capture neutral island!
            if (isl.capturingPlayerId !== pl.id) {
              isl.capturingPlayerId = pl.id;
              isl.captureProgress = 0;
            }
            isl.captureProgress = Math.min(100, isl.captureProgress + dt * 28);
            if (isl.captureProgress >= 100) {
              isl.ownerId = pl.id;
              isl.ownerName = pl.name;
              isl.ownerColor = pl.factionColor;
              isl.captureProgress = 0;
              isl.capturingPlayerId = null;
              this.emitAudio('bell');
              this.addLog(`🏴‍☠️ ${pl.name} כבש את האי ${isl.name}! (+1 תהילה)`, 'title');
              this.recomputeTitlesAndInfamy();
            }
          } else if (isl.ownerId !== pl.id) {
            if (isl.wallHp <= 0) {
              // Unwalled enemy island: can be blockaded OR captured!
              isl.blockadedBy = pl.id;
              isl.blockadeColor = pl.factionColor;
              isl.captureProgress = Math.min(100, isl.captureProgress + dt * 16);
              if (isl.captureProgress >= 100) {
                const oldOwner = isl.ownerName;
                isl.ownerId = pl.id;
                isl.ownerName = pl.name;
                isl.ownerColor = pl.factionColor;
                isl.blockadedBy = null;
                isl.blockadeColor = null;
                isl.captureProgress = 0;
                this.emitAudio('bell');
                this.addLog(`⚔️ ${pl.name} כבש את ${isl.name} מידי ${oldOwner ?? 'היריב'}!`, 'combat');
                this.recomputeTitlesAndInfamy();
              }
            } else {
              // Walled enemy island: circling establishes Naval Blockade (מצור ימי) siphoning 50% resources!
              if (isl.blockadedBy !== pl.id) {
                isl.blockadeProgress = Math.min(100, isl.blockadeProgress + dt * 30);
                if (isl.blockadeProgress >= 100) {
                  isl.blockadedBy = pl.id;
                  isl.blockadeColor = pl.factionColor;
                  this.addLog(`🔴 ${pl.name} הטיל מצור ימי על ${isl.name} ושואב 50% ממשאביו!`, 'combat');
                  this.recomputeTitlesAndInfamy();
                }
              }
            }
          } else if (isl.ownerId === pl.id && isl.blockadedBy) {
            // Owner sailed back home to lift blockade!
            isl.blockadedBy = null;
            isl.blockadeColor = null;
            isl.blockadeProgress = 0;
            this.addLog(`🛡️ ${pl.name} שבר את המצור הימי על ${isl.name}!`, 'info');
            this.recomputeTitlesAndInfamy();
          }
        }
      }

      // Coastal Cannon Tower auto-tracking & firing at hostile ships
      if (isl.upgrades.towerLevel > 0 && isl.ownerId) {
        const cd = (this.towerCooldowns.get(isl.id) ?? 0) - dt;
        if (cd <= 0) {
          const targetShip = Array.from(this.ships.values()).find(
            (s) =>
              !s.sinking &&
              s.playerId !== isl.ownerId &&
              Math.hypot(s.x - isl.x, s.z - isl.z) < 42
          );
          if (targetShip) {
            this.towerCooldowns.set(isl.id, isl.upgrades.towerLevel >= 2 ? 2.2 : 3.2);
            const victim = this.players.get(targetShip.playerId);
            const owner = this.players.get(isl.ownerId);
            let dmg = isl.upgrades.towerLevel >= 2 ? 20 : 14;
            if (this.expansions.captainsEnabled && victim?.captainId === 'smuggler') {
              dmg = Math.round(dmg * 0.5);
            }
            if (targetShip.invulnerableTimer <= 0) {
              targetShip.hp = Math.max(0, targetShip.hp - dmg);
            }
            this.emitAudio('cannon');
            this.emitVfx({
              id: `twr-${Date.now()}-${Math.random()}`,
              kind: 'tower_shot',
              fromX: isl.x,
              fromY: 6.2,
              fromZ: isl.z,
              toX: targetShip.x,
              toY: 1.5,
              toZ: targetShip.z,
              count: 1,
              hit: true,
              damage: dmg,
              color: '#fb923c',
            });
            if (targetShip.hp <= 0 && owner && victim && !targetShip.sinking) {
              this.handleShipSunk(owner, victim, targetShip);
            }
          }
        } else {
          this.towerCooldowns.set(isl.id, cd);
        }
      }
    }
  }

  private updateBots(dt: number) {
    for (const p of this.players.values()) {
      if (!p.isBot || p.id !== this.turnPlayerId) continue;
      p.botDecisionTimer -= dt;
      if (p.botDecisionTimer > 0) continue;
      p.botDecisionTimer = 1.8 + Math.random() * 1.0;

      if (this.turnStep === 'ROLL_DICE') {
        this.executeRollDice(p);
        continue;
      }

      const ship = this.ships.get(p.id);
      if (!ship || ship.sinking) continue;

      // Try upgrading an owned island if rich enough
      const ownedIsl = this.islands.find((i) => i.ownerId === p.id && i.upgrades.wallLevel < 1);
      if (ownedIsl && p.resources.wood >= 25 && p.resources.iron >= 25 && p.resources.gold >= 15) {
        p.resources.wood -= 25;
        p.resources.iron -= 25;
        p.resources.gold -= 15;
        p.upgradesBuilt += 1;
        ownedIsl.upgrades.wallLevel = 1;
        ownedIsl.wallHp = 100;
        ownedIsl.maxWallHp = 100;
        this.turnActions.builtOrTraded = true;
        this.recomputeTitlesAndInfamy();
      }

      // Steer toward nearest unowned island or rival ship
      const neutral = this.islands.find((i) => !i.ownerId);
      if (neutral) {
        ship.targetWaypoint = { x: neutral.x + neutral.radius + 6, z: neutral.z };
        this.turnActions.moved = true;
      } else {
        const enemy = Array.from(this.ships.values()).find((s) => s.playerId !== p.id && !s.sinking);
        if (enemy) {
          ship.targetWaypoint = { x: enemy.x + 12, z: enemy.z + 12 };
          this.turnActions.moved = true;
          if (Math.hypot(enemy.x - ship.x, enemy.z - ship.z) < 38) {
            this.turnActions.fired = true;
            this.executeBroadsideForPlayer(p, 'auto');
          }
        }
      }

      if (this.turnTimer < TURN_DURATION_SEC - 5.0) {
        this.advanceTurn();
        break;
      }
    }
  }

  // === Dynamic Titles (+2 Infamy) & Victory Check (12 Infamy) ===
  private recomputeTitlesAndInfamy() {
    const prevTitles = { ...this.titles };
    const allPlayers = Array.from(this.players.values());

    // Count islands & blockades per player
    const territoryCount = new Map<string, number>();
    for (const p of allPlayers) {
      p.islandsOwned = 0;
      territoryCount.set(p.id, 0);
    }
    for (const isl of this.islands) {
      if (isl.ownerId) {
        const pl = this.players.get(isl.ownerId);
        if (pl) {
          pl.islandsOwned += 1;
          territoryCount.set(pl.id, (territoryCount.get(pl.id) ?? 0) + 1);
        }
      }
      if (isl.blockadedBy) {
        territoryCount.set(isl.blockadedBy, (territoryCount.get(isl.blockadedBy) ?? 0) + 1);
      }
    }

    // 1. אימת הימים (Most kills, min 1)
    this.titles.terrorOfTheSeas = this.computeTitleHolder(
      allPlayers,
      (p) => p.kills,
      1,
      this.titles.terrorOfTheSeas
    );
    // 2. שליט הארכיפלג (Most islands + blockades, min 2)
    this.titles.rulerOfArchipelago = this.computeTitleHolder(
      allPlayers,
      (p) => territoryCount.get(p.id) ?? 0,
      2,
      this.titles.rulerOfArchipelago
    );
    // 3. אדריכל המבצרים (Most upgrades built, min 2)
    this.titles.masterBuilder = this.computeTitleHolder(
      allPlayers,
      (p) => p.upgradesBuilt,
      2,
      this.titles.masterBuilder
    );

    if (this.titles.terrorOfTheSeas && this.titles.terrorOfTheSeas !== prevTitles.terrorOfTheSeas) {
      const holder = this.players.get(this.titles.terrorOfTheSeas);
      if (holder) this.addLog(`🏆 ${holder.name} זכה בתואר "אימת הימים" (+2 תהילה)!`, 'title');
    }
    if (
      this.titles.rulerOfArchipelago &&
      this.titles.rulerOfArchipelago !== prevTitles.rulerOfArchipelago
    ) {
      const holder = this.players.get(this.titles.rulerOfArchipelago);
      if (holder) this.addLog(`👑 ${holder.name} זכה בתואר "שליט הארכיפלג" (+2 תהילה)!`, 'title');
    }
    if (this.titles.masterBuilder && this.titles.masterBuilder !== prevTitles.masterBuilder) {
      const holder = this.players.get(this.titles.masterBuilder);
      if (holder) this.addLog(`🏰 ${holder.name} זכה בתואר "אדריכל המבצרים" (+2 תהילה)!`, 'title');
    }

    // Compute total Infamy per Captain & check 12-point Victory!
    for (const p of allPlayers) {
      let infamy = p.islandsOwned + p.kills + Math.floor(p.upgradesBuilt / 2);
      if (this.titles.terrorOfTheSeas === p.id) infamy += 2;
      if (this.titles.rulerOfArchipelago === p.id) infamy += 2;
      if (this.titles.masterBuilder === p.id) infamy += 2;
      p.infamy = infamy;

      if (this.phase === 'PLAYING' && p.infamy >= VICTORY_INFAMY && !this.winnerId) {
        this.winnerId = p.id;
        this.phase = 'VICTORY';
        this.timeScale = 0.65;
        this.emitAudio('victory');
        this.broadcastHaptics([150, 80, 150, 80, 350]);
        this.addLog(`🎆 ניצחון אגדי! ${p.name} הגיע ל-${p.infamy} נקודות תהילה ושולט בארכיפלג!`, 'victory');
      }
    }
  }

  private computeTitleHolder(
    players: InternalPlayer[],
    scoreFn: (p: InternalPlayer) => number,
    minThreshold: number,
    currentHolderId: string | null
  ): string | null {
    const currentScore = currentHolderId
      ? scoreFn(players.find((p) => p.id === currentHolderId) ?? players[0])
      : 0;
    let bestId = currentHolderId && currentScore >= minThreshold ? currentHolderId : null;
    let bestScore = bestId ? currentScore : minThreshold - 1;

    for (const p of players) {
      const sc = scoreFn(p);
      if (sc > bestScore && sc >= minThreshold) {
        bestScore = sc;
        bestId = p.id;
      }
    }
    return bestId;
  }

  // === Deck & Resource Helpers ===
  private drawCardForPlayer(p: InternalPlayer) {
    if (p.hand.length >= MAX_HAND_SIZE) return;
    const pool = this.expansions.chaosDeckEnabled
      ? [...BASE_DECK_CARD_IDS, ...EXPANSION_CHAOS_CARD_IDS]
      : BASE_DECK_CARD_IDS;
    const cardId = pool[Math.floor(Math.random() * pool.length)];
    p.hand.push({
      instanceId: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      cardId,
    });
  }

  private sanitizeResourceBundle(b: Partial<Resources>): Partial<Resources> {
    const out: Partial<Resources> = {};
    for (const k of ['wood', 'iron', 'rum', 'gold'] as ResourceType[]) {
      const v = Math.max(0, Math.floor(Number(b[k] ?? 0)));
      if (v > 0) out[k] = v;
    }
    return out;
  }

  private hasResources(p: InternalPlayer, b: Partial<Resources>): boolean {
    for (const k of ['wood', 'iron', 'rum', 'gold'] as ResourceType[]) {
      if ((b[k] ?? 0) > p.resources[k]) return false;
    }
    return true;
  }

  private transferResources(
    from: InternalPlayer,
    to: InternalPlayer,
    b: Partial<Resources>,
    nullifyGold: boolean
  ) {
    for (const k of ['wood', 'iron', 'rum', 'gold'] as ResourceType[]) {
      const amt = b[k] ?? 0;
      if (amt <= 0) continue;
      from.resources[k] = Math.max(0, from.resources[k] - amt);
      if (!(nullifyGold && k === 'gold')) {
        to.resources[k] += amt;
      }
    }
  }

  private addLog(textHe: string, tone: LogEntry['tone']) {
    this.logs.unshift({
      id: `log-${Date.now()}-${Math.random()}`,
      textHe,
      tone,
      timestamp: Date.now(),
    });
    if (this.logs.length > 18) this.logs.length = 18;
  }

  private emitVfx(evt: CombatEffectEvent) {
    this.io.to(this.roomCode).emit('vfx:event', evt);
  }

  private emitAudio(
    cue: Parameters<ServerToClientEvents['audio:cue']>[0]
  ) {
    this.io.to(this.roomCode).emit('audio:cue', cue);
  }

  private broadcastHaptics(pattern: number[]) {
    this.io.to(this.roomCode).emit('haptic:pulse', pattern);
  }

  private sendPrivateState(p: InternalPlayer) {
    if (!p.socketId) return;
    const incoming = Array.from(this.pendingTrades.values()).filter((t) => t.toPlayerId === p.id);
    const priv: PlayerPrivateState = {
      playerId: p.id,
      sessionToken: p.sessionToken,
      isAdmin: p.isAdmin,
      hand: p.hand,
      pendingIncomingTrades: incoming,
    };
    this.io.to(p.socketId).emit('player:private', priv);
  }

  public getSnapshot(): RoomSnapshot {
    const publicPlayers: PlayerPublicState[] = Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      isAdmin: p.isAdmin,
      connected: p.connected,
      factionColor: p.factionColor,
      accentColor: p.accentColor,
      captainId: p.captainId,
      resources: p.resources,
      kills: p.kills,
      upgradesBuilt: p.upgradesBuilt,
      islandsOwned: p.islandsOwned,
      infamy: p.infamy,
      handCount: p.hand.length,
    }));

    return {
      roomCode: this.roomCode,
      phase: this.phase,
      paused: this.paused,
      timeScale: this.timeScale,
      serverTime: Date.now(),
      cycleTimer: Math.max(0, this.cycleTimer),
      cycleNumber: this.cycleNumber,
      turnPlayerId: this.turnPlayerId,
      turnStep: this.turnStep,
      turnTimer: Math.max(0, this.turnTimer),
      turnNumber: this.turnNumber,
      turnActions: { ...this.turnActions },
      lastDiceRoll: this.lastDiceRoll,
      duskFactor: this.duskFactor,
      wind: this.wind,
      expansions: { ...this.expansions },
      players: publicPlayers,
      ships: Array.from(this.ships.values()),
      islands: this.islands,
      lootCrates: this.lootCrates,
      kraken: this.kraken,
      titles: this.titles,
      interrupt: this.interrupt,
      winnerId: this.winnerId,
      logs: this.logs,
      joinUrlBase: this.joinUrlBase,
    };
  }

  public broadcastSnapshot() {
    this.io.to(this.roomCode).emit('room:snapshot', this.getSnapshot());
  }
}
