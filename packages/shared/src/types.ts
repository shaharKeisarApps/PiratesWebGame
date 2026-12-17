export type ResourceType = 'wood' | 'iron' | 'rum' | 'gold';

export interface Resources {
  wood: number;
  iron: number;
  rum: number;
  gold: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface WindState {
  angle: number; // radians in XZ plane
  speed: number;
}

export type RoomPhase = 'LOBBY' | 'PLAYING' | 'INTERRUPT_BULLET_TIME' | 'VICTORY';

export type CaptainId =
  | 'smuggler'
  | 'iron_admiral'
  | 'sea_witch'
  | 'port_queen'
  | 'arch_pirate'
  | 'mad_navigator';

export type CardTriggerContext = 'combat' | 'siege' | 'trade' | 'any';

export type ChaosCardId =
  // 6 Base Cards
  | 'wet_gunpowder'
  | 'rum_reinforcement'
  | 'tailwind'
  | 'royal_tax'
  | 'smuggler_ambush'
  | 'neptune_blessing'
  // 4 Advanced Chaos Expansion Cards
  | 'hungry_kraken'
  | 'sea_sickness'
  | 'barrel_swap'
  | 'fake_treasure_map';

export interface ChaosCardInstance {
  instanceId: string;
  cardId: ChaosCardId;
}

export interface ChaosCardDef {
  id: ChaosCardId;
  nameHe: string;
  descriptionHe: string;
  flavorHe: string;
  contexts: CardTriggerContext[];
  isExpansion: boolean;
  accentColor: string;
  icon: string;
}

export interface CaptainDef {
  id: CaptainId;
  nameHe: string;
  titleHe: string;
  perkHe: string;
  icon: string;
  accentColor: string;
}

export interface RoomExpansions {
  /** Extension 1 (Basic): Asymmetric Captains */
  captainsEnabled: boolean;
  /** Extension 2 (Addition on top of Extension 1): Advanced Munchkin Chaos Deck */
  chaosDeckEnabled: boolean;
}

export interface ShipState {
  id: string;
  playerId: string;
  name: string;
  factionColor: string;
  accentColor: string;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  hp: number;
  maxHp: number;
  sinking: boolean;
  sinkProgress: number;
  respawnTimer: number;
  invulnerableTimer: number;
  downwindBoost: boolean;
  targetWaypoint: Vec2 | null;
  anchored: boolean;
  sprintTimer: number;
  broadsideCooldown: number;
  /** Active debuffs/buffs */
  cursedTimer: number; // מחלת ים (-30% combat)
  shieldTimer: number; // ברכת נפטון
  tailwindTimer: number; // רוח גבית
  stormHijackTimer: number; // מפת אוצר מזויפת
  wetGunpowderTimer: number; // אבק שריפה רטוב
  rumBoostTimer: number; // תגבורת רום
}

export interface IslandUpgrades {
  wallLevel: number; // 0..2 (חומת אבן)
  towerLevel: number; // 0..2 (מגדל תותחים)
  portLevel: number; // 0..2 (נמל ומנסרה)
}

export type IslandPowerId =
  | 'cheap_cannon'
  | 'swift_wind'
  | 'free_shipyard'
  | 'sea_customs'
  | 'storm_shield'
  | 'mystery_card';

export interface IslandPowerDef {
  id: IslandPowerId;
  nameHe: string;
  descHe: string;
  icon: string;
}

export interface IslandState {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
  resourceType: ResourceType;
  diceToken: number;
  powerId: IslandPowerId;
  beaconTimer: number;
  ownerId: string | null;
  ownerName: string | null;
  ownerColor: string | null;
  captureProgress: number; // 0..100
  capturingPlayerId: string | null;
  wallHp: number;
  maxWallHp: number;
  blockadedBy: string | null;
  blockadeColor: string | null;
  blockadeProgress: number; // 0..100
  upgrades: IslandUpgrades;
  seed: number;
}

export interface LootCrateState {
  id: string;
  x: number;
  z: number;
  gold: number;
  rum: number;
  wood: number;
  createdAt: number;
}

export interface KrakenState {
  active: boolean;
  x: number;
  z: number;
  timer: number;
  maxDuration: number;
}

export interface TradeOfferState {
  id: string;
  fromPlayerId: string;
  fromPlayerName: string;
  toPlayerId: string;
  toPlayerName: string;
  offer: Partial<Resources>;
  request: Partial<Resources>;
  createdAt: number;
}

export interface InterruptStackEntry {
  id: string;
  playerId: string;
  playerName: string;
  playerColor: string;
  cardId: ChaosCardId;
  targetPlayerId?: string;
  targetPlayerName?: string;
  timestamp: number;
}

export interface InterruptState {
  id: string;
  context: CardTriggerContext;
  headlineHe: string;
  subtitleHe: string;
  initiatorId: string;
  targetId?: string;
  focusX: number;
  focusZ: number;
  timeRemaining: number;
  maxTime: number;
  stack: InterruptStackEntry[];
  passedPlayerIds: string[];
  pendingTrade?: TradeOfferState;
}

export interface DynamicTitlesState {
  terrorOfTheSeas: string | null; // אימת הימים (most kills)
  rulerOfArchipelago: string | null; // שליט הארכיפלג (most islands + blockades)
  masterBuilder: string | null; // אדריכל המבצרים (most upgrades)
}

export interface PlayerPublicState {
  id: string;
  name: string;
  isAdmin: boolean;
  connected: boolean;
  factionColor: string;
  accentColor: string;
  captainId: CaptainId | null;
  resources: Resources;
  kills: number;
  upgradesBuilt: number;
  islandsOwned: number;
  infamy: number;
  handCount: number;
}

export interface PlayerPrivateState {
  playerId: string;
  sessionToken: string;
  isAdmin: boolean;
  hand: ChaosCardInstance[];
  pendingIncomingTrades: TradeOfferState[];
}

export interface LogEntry {
  id: string;
  textHe: string;
  tone: 'info' | 'combat' | 'chaos' | 'build' | 'title' | 'victory';
  timestamp: number;
}

export interface CombatEffectEvent {
  id: string;
  kind: 'broadside' | 'tower_shot' | 'explosion' | 'splash' | 'build_dust' | 'kraken_erupt' | 'sunk' | 'loot';
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  count?: number;
  hit?: boolean;
  damage?: number;
  isCrit?: boolean;
  labelHe?: string;
  color?: string;
  shipId?: string;
  side?: number;
}

export interface FloatingTextEvent {
  id: string;
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  isCrit?: boolean;
}

export type TurnStep = 'ROLL_DICE' | 'CAPTAIN_ACTIONS';

export interface DiceRollState {
  d1: number;
  d2: number;
  total: number;
  rolledBy: string;
  timestamp: number;
}

export interface TurnActionsState {
  moved: boolean;
  builtOrTraded: boolean;
  fired: boolean;
}

export interface RoomSnapshot {
  roomCode: string;
  phase: RoomPhase;
  paused: boolean;
  timeScale: number; // 1.0 normal, 0.15 Bullet-Time
  serverTime: number;
  cycleTimer: number; // counts down 60 -> 0
  cycleNumber: number;
  turnPlayerId: string | null;
  turnStep: TurnStep;
  turnTimer: number; // counts down TURN_DURATION_SEC -> 0
  turnNumber: number;
  turnActions: TurnActionsState;
  lastDiceRoll: DiceRollState | null;
  duskFactor: number; // 0..1
  wind: WindState;
  expansions: RoomExpansions;
  players: PlayerPublicState[];
  ships: ShipState[];
  islands: IslandState[];
  lootCrates: LootCrateState[];
  kraken: KrakenState;
  titles: DynamicTitlesState;
  interrupt: InterruptState | null;
  winnerId: string | null;
  logs: LogEntry[];
  joinUrlBase: string;
}
