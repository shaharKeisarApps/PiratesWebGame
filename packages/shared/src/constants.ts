import { Resources, ResourceType } from './types.js';

export const GAME_VERSION = 'v2.2 · תפריט הרפתקה';
export const WORLD_RADIUS = 105;
export const VICTORY_INFAMY = 12;
export const TURN_DURATION_SEC = 90;
export const CYCLE_DURATION_SEC = 60;
export const INTERRUPT_INITIAL_SEC = 7.0;
export const INTERRUPT_RESET_SEC = 4.0;
export const MAX_HAND_SIZE = 5;
export const MIN_PLAYERS_TO_START = 2; // 3-6 recommended; allow 2 for quick testing/duels
export const MAX_PLAYERS = 6;

export const WIN_CONDITIONS_HE = [
  { icon: '🏝️', label: 'כיבוש אי', points: '+1 תהילה' },
  { icon: '🏰', label: 'שדרוג אי (חומה/מגדל/נמל)', points: '+1 תהילה' },
  { icon: '⚔️', label: 'הטבעת ספינת יריב', points: '+1 תהילה' },
  { icon: '👑', label: 'תואר דינמי (המוביל בקטגוריה)', points: '+2 תהילה' },
] as const;

export const DICE_TOKENS = [4, 5, 6, 8, 9, 10, 6] as const;

export const ISLAND_POWERS = {
  cheap_cannon: {
    id: 'cheap_cannon',
    nameHe: 'תותח מוזל',
    descHe: 'שדרוג מגדל תותחים ב-30% הנחה',
    icon: '💣',
  },
  swift_wind: {
    id: 'swift_wind',
    nameHe: 'רוח מהירה',
    descHe: '+20% מהירות לספינות הבעלים',
    icon: '💨',
  },
  free_shipyard: {
    id: 'free_shipyard',
    nameHe: 'מספנה חינם',
    descHe: '25% הנחה בשדרוג נמל וריפוי קל',
    icon: '⚓',
  },
  sea_customs: {
    id: 'sea_customs',
    nameHe: 'מכס ימי',
    descHe: '+8 זהב בונוס בכל הפקה של האי',
    icon: '🪙',
  },
  storm_shield: {
    id: 'storm_shield',
    nameHe: 'מגן סערה',
    descHe: 'חומת אבן חזקה ב-35% יותר',
    icon: '🛡️',
  },
  mystery_card: {
    id: 'mystery_card',
    nameHe: 'קלף מסתורין',
    descHe: 'שליפת קלף כאוס כשהקובייה פוגעת באי',
    icon: '🃏',
  },
} as const;

export const UPGRADE_COSTS: Record<'wall' | 'tower' | 'port', Resources> = {
  wall: { wood: 25, iron: 25, rum: 0, gold: 15 },
  tower: { wood: 20, iron: 35, rum: 5, gold: 25 },
  port: { wood: 35, iron: 15, rum: 10, gold: 20 },
};

export const FACTION_COLORS = [
  { name: 'ארגמן הדם', primary: '#d93829', accent: '#f5b041' },
  { name: 'תכלת הסערה', primary: '#1e88e5', accent: '#80deea' },
  { name: 'ירוק הברקת', primary: '#2e7d32', accent: '#aed581' },
  { name: 'זהב השמש', primary: '#f9a825', accent: '#fff59d' },
  { name: 'סגול המצולות', primary: '#8e24aa', accent: '#ce93d8' },
  { name: 'נחושת הברזל', primary: '#e65100', accent: '#ffcc80' },
];

export const RESOURCE_LABELS_HE: Record<ResourceType, string> = {
  wood: 'עץ',
  iron: 'ברזל',
  rum: 'רום',
  gold: 'זהב',
};

export const TITLE_LABELS_HE = {
  terrorOfTheSeas: { name: 'אימת הימים', desc: 'הכי הרבה הטבעות (+2 תהילה)' },
  rulerOfArchipelago: { name: 'שליט הארכיפלג', desc: 'הכי הרבה איים ומצורים (+2 תהילה)' },
  masterBuilder: { name: 'אדריכל המבצרים', desc: 'הכי הרבה ביצורים ונמלים (+2 תהילה)' },
};

export const HE_STRINGS = {
  GAME_TITLE: 'שודדי הארכיפלג',
  SUBTITLE: 'מלחמת ים חיה לטלוויזיה ולניידים',
  SANDBOX_BADGE: 'מצב תצוגה תלת-ממדית (WebGPU)',
  BULLET_TIME_TITLE: 'רגע! התערבות ימית!',
  COMBAT_HIT: (dmg: number) => `-${dmg} פגיעה!`,
  COMBAT_CRIT: (dmg: number) => `-${dmg} קריטי!`,
  COMBAT_BLOCKED: 'נחסם בחומה!',
  COMBAT_SUNK: 'טבעה!',
  LOOT_SCOOPED: '+שלל!',
  UPGRADE_WALL: 'נבנתה חומת אבן!',
  UPGRADE_TOWER: 'הוצב מגדל תותחים!',
  UPGRADE_PORT: 'שודרג נמל ומנסרה!',
  WIND_BOOST: 'רוח גבית +25%',
  KRAKEN_AWAKENS: 'הקראקן התעורר מהמצולות!',
};

export const ISLAND_NAMES_HE = [
  'טורטוגה',
  'מפרץ השלדים',
  'אי האלמוגים',
  'מבצר הברזל',
  'חוף הרום',
  'צוק הסערה',
  'כף הזהב',
];
