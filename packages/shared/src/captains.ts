import { CaptainDef, CaptainId } from './types.js';

export const CAPTAINS: Record<CaptainId, CaptainDef> = {
  smuggler: {
    id: 'smuggler',
    nameHe: 'המבריח',
    titleHe: 'צל הערפל',
    perkHe: '+20% מהירות הפלגה ו-50% עמידות לאש מגדלי חוף',
    icon: 'ghost',
    accentColor: '#38bdf8',
  },
  iron_admiral: {
    id: 'iron_admiral',
    nameHe: 'אדמירל הברזל',
    titleHe: 'מבצר צף',
    perkHe: '+30 חיים מרביים לספינה (130) ו-+15% עוצמת מטח תותחים',
    icon: 'shield',
    accentColor: '#94a3b8',
  },
  sea_witch: {
    id: 'sea_witch',
    nameHe: 'מכשפת הים',
    titleHe: 'שליטת הקללות',
    perkHe: 'קלפי הכאוס שלך חזקים ב-+25% ומתחילה עם קלף נוסף ביד',
    icon: 'sparkles',
    accentColor: '#c084fc',
  },
  port_queen: {
    id: 'port_queen',
    nameHe: 'מלכת הנמלים',
    titleHe: 'אדריכלית הזהב',
    perkHe: 'בנייה ושדרוג איים זולים ב-25% ו-+15 זהב בונוס בכל מחזור',
    icon: 'crown',
    accentColor: '#fbbf24',
  },
  arch_pirate: {
    id: 'arch_pirate',
    nameHe: 'שודד העל',
    titleHe: 'אימת הציים',
    perkHe: 'הטבעת ספינות מפילה שלל כפול ו-+20% סיכוי לפגיעה קריטית',
    icon: 'skull',
    accentColor: '#f87171',
  },
  mad_navigator: {
    id: 'mad_navigator',
    nameHe: 'הנווט המטורף',
    titleHe: 'רוכב הסערות',
    perkHe: 'רוח גבית מעניקה +45% מהירות (במקום +25%) וסיבוב הגה חד במיוחד',
    icon: 'compass',
    accentColor: '#34d399',
  },
};

export const CAPTAIN_LIST: CaptainDef[] = Object.values(CAPTAINS);
