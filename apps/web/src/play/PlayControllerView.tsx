import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { MenuBackdrop, GameLogo, PlankButton, ParchmentPanel, HowToPlayPanel } from '../ui/MainMenu';
import {
  CAPTAIN_LIST,
  CHAOS_CARDS,
  HE_STRINGS,
  ISLAND_POWERS,
  PlayerPrivateState,
  RESOURCE_LABELS_HE,
  Resources,
  ResourceType,
  RoomSnapshot,
  TITLE_LABELS_HE,
  UPGRADE_COSTS,
  VICTORY_INFAMY,
  WIN_CONDITIONS_HE,
  WORLD_RADIUS,
} from '@corsairs/shared';
import {
  createGameSocket,
  GameSocket,
  getGlobalSessionToken,
  getOrCreateSessionToken,
} from '../net/socket';
import {
  Anchor,
  Bot,
  Castle,
  CheckCircle2,
  Circle,
  Compass,
  Crosshair,
  Crown,
  Dices,
  Flame,
  Hammer,
  Handshake,
  HelpCircle,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  ScrollText,
  Shield,
  Shuffle,
  SkipForward,
  Skull,
  Sparkles,
  Trophy,
  Wind,
  X,
  Zap,
} from 'lucide-react';

type TabKey = 'nav' | 'build' | 'trade' | 'cards' | 'board';

function pulseHaptics(pattern: number | number[]) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore unsupported environments
    }
  }
}

export const PlayControllerView: React.FC = () => {
  const socketRef = useRef<GameSocket | null>(null);
  const initialRoom = useMemo(() => {
    const p = new URLSearchParams(window.location.search);
    return (p.get('room') || localStorage.getItem('corsairs_last_room') || '').toUpperCase();
  }, []);

  const [roomCodeInput, setRoomCodeInput] = useState(initialRoom);
  const [nameInput, setNameInput] = useState(localStorage.getItem('corsairs_captain_name') || '');
  const [joinedRoomCode, setJoinedRoomCode] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [privateState, setPrivateState] = useState<PlayerPrivateState | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('nav');
  const [selectedTargetId, setSelectedTargetId] = useState<string>('');
  const [tradePartnerId, setTradePartnerId] = useState<string>('');
  const [offerRes, setOfferRes] = useState<ResourceType>('wood');
  const [requestRes, setRequestRes] = useState<ResourceType>('gold');
  const [errorMsg, setErrorMsg] = useState('');
  const [showWinGuide, setShowWinGuide] = useState(false);
  const [menuView, setMenuView] = useState<'home' | 'join' | 'help'>(initialRoom ? 'join' : 'home');

  useEffect(() => {
    const socket = createGameSocket();
    socketRef.current = socket;

    socket.on('connect', () => {
      // Auto-reconnect if player already joined this room previously
      const savedRoom = (localStorage.getItem('corsairs_last_room') || '').trim().toUpperCase();
      const savedName = localStorage.getItem('corsairs_captain_name');
      const urlRoom = (new URLSearchParams(window.location.search).get('room') || '').trim().toUpperCase();
      const targetRoom = urlRoom || savedRoom;
      if (targetRoom && savedName && localStorage.getItem(`corsairs_session_${targetRoom}`)) {
        const token = getOrCreateSessionToken(targetRoom);
        socket.emit('player:join', { roomCode: targetRoom, name: savedName, sessionToken: token }, (res) => {
          if (res.ok) {
            setJoinedRoomCode(targetRoom);
          } else {
            localStorage.removeItem(`corsairs_session_${targetRoom}`);
            if (localStorage.getItem('corsairs_last_room')?.toUpperCase() === targetRoom) {
              localStorage.removeItem('corsairs_last_room');
            }
            if (!urlRoom) {
              setRoomCodeInput((prev) => (prev.toUpperCase() === targetRoom ? '' : prev));
            }
          }
        });
      }
    });

    socket.on('room:snapshot', (snap) => setSnapshot(snap));
    socket.on('player:private', (priv) => setPrivateState(priv));
    socket.on('haptic:pulse', (pattern) => pulseHaptics(pattern));
    socket.on('room:error', (msg) => {
      pulseHaptics([60, 40, 60]);
      setErrorMsg(msg);
      setTimeout(() => setErrorMsg(''), 3000);
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  // Auto-open Chaos Cards tab when Bullet-Time Interrupt triggers!
  useEffect(() => {
    if (snapshot?.phase === 'INTERRUPT_BULLET_TIME') {
      setActiveTab('cards');
    }
  }, [snapshot?.phase]);

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const code = roomCodeInput.trim().toUpperCase();
    const name = nameInput.trim() || 'קפטן אמיץ';
    if (code.length < 4) {
      setErrorMsg('הזינו קוד חדר בן 4 אותיות מהטלוויזיה.');
      return;
    }
    localStorage.setItem('corsairs_captain_name', name);
    const hadSession = Boolean(localStorage.getItem(`corsairs_session_${code}`));
    const token = getOrCreateSessionToken(code);
    socketRef.current?.emit('player:join', { roomCode: code, name, sessionToken: token }, (res) => {
      if (res.ok) {
        localStorage.setItem('corsairs_last_room', code);
        pulseHaptics([50, 30, 80]);
        setJoinedRoomCode(code);
      } else {
        if (!hadSession) {
          localStorage.removeItem(`corsairs_session_${code}`);
        }
        if (localStorage.getItem('corsairs_last_room')?.toUpperCase() === code) {
          localStorage.removeItem('corsairs_last_room');
        }
        setErrorMsg(res.error ?? 'לא ניתן להצטרף לחדר.');
      }
    });
  };

  const handleCreateRoom = () => {
    const name = nameInput.trim() || 'קפטן מייסד';
    localStorage.setItem('corsairs_captain_name', name);
    const token = getGlobalSessionToken();
    socketRef.current?.emit('player:create_room', { name, sessionToken: token }, (res) => {
      if (res.ok && res.roomCode) {
        localStorage.setItem('corsairs_last_room', res.roomCode);
        localStorage.setItem(`corsairs_session_${res.roomCode}`, token);
        pulseHaptics([70, 40, 120]);
        setJoinedRoomCode(res.roomCode);
      } else {
        setErrorMsg(res.error ?? 'שגיאה ביצירת חדר.');
      }
    });
  };

  const me = snapshot?.players.find((p) => p.id === privateState?.playerId);
  const myShip = snapshot?.ships.find((s) => s.playerId === privateState?.playerId);
  const rivals = (snapshot?.players ?? []).filter((p) => p.id !== privateState?.playerId);
  const myIslands = (snapshot?.islands ?? []).filter((i) => i.ownerId === privateState?.playerId);

  const handleRadarTap = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1; // -1..1
    const nz = ((e.clientY - rect.top) / rect.height) * 2 - 1; // -1..1
    const wx = nx * WORLD_RADIUS;
    const wz = nz * WORLD_RADIUS;
    pulseHaptics(25);
    socketRef.current?.emit('ship:set_waypoint', { x: wx, z: wz });
  };

  // === JOIN / CREATE SCREEN (adventure main menu) ===
  if (!joinedRoomCode || !snapshot || !me) {
    return (
      <MenuBackdrop compact>
        <div className="flex w-full max-w-sm flex-col items-center gap-5 mt-24">
          <GameLogo small />
          <AnimatePresence mode="wait">
            {menuView === 'home' && (
              <motion.div key="home" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: 0.4 }} className="flex w-full flex-col gap-3 px-6">
                {errorMsg && (
                  <div className="rounded-lg border border-red-400/60 bg-red-950/85 px-3 py-2 text-center text-xs font-bold text-red-200">{errorMsg}</div>
                )}
                <PlankButton variant="gold" onClick={() => setMenuView('join')}>⚓ הצטרפו לצוות</PlankButton>
                <PlankButton onClick={handleCreateRoom}>👑 פתחו חדר חדש</PlankButton>
                <PlankButton onClick={() => setMenuView('help')}>📜 איך משחקים?</PlankButton>
              </motion.div>
            )}
            {menuView === 'join' && (
              <ParchmentPanel key="join" title="גיוס לצוות" className="w-full">
                {errorMsg && (
                  <div className="mb-3 rounded-md border border-red-700/60 bg-red-100 px-3 py-2 text-center text-xs font-bold text-red-800">{errorMsg}</div>
                )}
                <form onSubmit={handleJoinRoom} className="space-y-3">
                  <div>
                    <label>שם הקפטן שלך</label>
                    <input value={nameInput} onChange={(e) => setNameInput(e.target.value)} placeholder="למשל: קפטן שחור-זקן" maxLength={18} />
                  </div>
                  <div>
                    <label>קוד החדר מהמסך</label>
                    <input
                      value={roomCodeInput}
                      onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                      placeholder="ABCD"
                      maxLength={4}
                      dir="ltr"
                      className="text-center font-mono text-2xl tracking-[0.28em]"
                    />
                  </div>
                  <PlankButton type="submit" variant="gold" className="w-full">הפליגו!</PlankButton>
                  <button type="button" onClick={() => setMenuView('home')} className="w-full text-center text-xs font-bold text-[#5b3a18] underline cursor-pointer">חזרה לתפריט</button>
                </form>
              </ParchmentPanel>
            )}
            {menuView === 'help' && <HowToPlayPanel key="help" onClose={() => setMenuView('home')} />}
          </AnimatePresence>
        </div>
      </MenuBackdrop>
    );
  }

  const isBulletTime = snapshot.phase === 'INTERRUPT_BULLET_TIME' && snapshot.interrupt;
  const activeTurnPlayer = snapshot.players.find((p) => p.id === snapshot.turnPlayerId) ?? null;
  const isMyTurn = snapshot.turnPlayerId === me.id;
  const canAct =
    snapshot.phase === 'LOBBY' ||
    (snapshot.phase === 'PLAYING' &&
      isMyTurn &&
      !snapshot.paused &&
      snapshot.turnStep === 'CAPTAIN_ACTIONS');

  return (
    <div
      className="h-[100dvh] w-full flex flex-col bg-[#061826] text-[#f8f1dc] overflow-hidden select-none"
      dir="rtl"
    >
      {/* Top Captain Status & Resource Bar */}
      <header className="shrink-0 border-b border-white/10 bg-slate-950/90 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-3.5 h-3.5 rounded-full shrink-0 ring-2 ring-white/40"
              style={{ backgroundColor: me.factionColor }}
            />
            <span className="font-black text-sm text-white truncate">{me.name}</span>
            {me.isAdmin && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                <Crown className="w-3 h-3" /> מנהל
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-xs font-black">
            {me.isAdmin &&
              (snapshot.phase === 'PLAYING' || snapshot.phase === 'INTERRUPT_BULLET_TIME') && (
                <button
                  onClick={() => socketRef.current?.emit('admin:toggle_pause')}
                  className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold cursor-pointer flex items-center gap-1 ${
                    snapshot.paused
                      ? 'border-emerald-400/60 bg-emerald-950/80 text-emerald-200'
                      : 'border-amber-400/40 bg-slate-800 text-amber-200'
                  }`}
                >
                  {snapshot.paused ? <Play className="w-3 h-3 fill-current" /> : <Pause className="w-3 h-3" />}
                  {snapshot.paused ? 'המשך' : 'השהה'}
                </button>
              )}
            <button
              onClick={() => setShowWinGuide(true)}
              className="rounded-lg bg-amber-500/20 border border-amber-400/35 px-2 py-0.5 text-amber-300 flex items-center gap-1 cursor-pointer"
              title="איך מנצחים?"
            >
              <span>🏆 {me.infamy}/{VICTORY_INFAMY}</span>
              <HelpCircle className="w-3.5 h-3.5 text-amber-200" />
            </button>
          </div>
        </div>

        {/* Victory Progress Bar */}
        <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-gradient-to-l from-amber-400 to-orange-500 transition-all"
            style={{ width: `${Math.max(0, Math.min(100, (me.infamy / VICTORY_INFAMY) * 100))}%` }}
          />
        </div>

        {/* Ship HP & 4 Resources Strip */}
        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] font-bold">
          <div className="flex items-center gap-1.5 flex-1">
            <span className="text-red-300">❤️ {Math.round(myShip?.hp ?? 100)}</span>
            <div className="h-2 flex-1 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-l from-emerald-400 to-lime-500 transition-all"
                style={{
                  width: `${Math.max(0, Math.min(100, ((myShip?.hp ?? 100) / (myShip?.maxHp ?? 100)) * 100))}%`,
                }}
              />
            </div>
          </div>
          <div className="flex items-center gap-2 text-slate-200">
            <span>🪵{me.resources.wood}</span>
            <span>⚙️{me.resources.iron}</span>
            <span>🥃{me.resources.rum}</span>
            <span className="text-amber-300">🪙{me.resources.gold}</span>
          </div>
        </div>
      </header>

      {/* Error Banner */}
      {errorMsg && (
        <div className="shrink-0 bg-red-900/90 px-3 py-1.5 text-center text-xs font-bold text-red-100">
          {errorMsg}
        </div>
      )}

      {/* Paused Banner */}
      {snapshot.paused && (
        <div className="shrink-0 bg-amber-950/95 border-b border-amber-400/50 px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black text-amber-200">
            <Pause className="w-4 h-4 text-amber-300" />
            המשחק מושהה כרגע — השעון עצר.
          </div>
          {me.isAdmin && (
            <button
              onClick={() => socketRef.current?.emit('admin:toggle_pause')}
              className="rounded-lg bg-amber-400 px-3 py-1 text-xs font-black text-slate-950 cursor-pointer"
            >
              המשך משחק
            </button>
          )}
        </div>
      )}

      {/* Turn Status & 2-Step Flow Banner */}
      {snapshot.phase === 'PLAYING' && !snapshot.paused && activeTurnPlayer && (
        <div
          className={`shrink-0 border-b px-3 py-2 ${
            isMyTurn
              ? 'border-emerald-400/50 bg-gradient-to-l from-emerald-950/95 via-slate-900 to-amber-950/80'
              : 'border-white/10 bg-slate-900/90'
          }`}
        >
          {isMyTurn ? (
            snapshot.turnStep === 'ROLL_DICE' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-black text-amber-300">
                  <span>🌟 תורך! שלב 1: הטלת קוביות ({Math.ceil(snapshot.turnTimer)}ש׳)</span>
                </div>
                <button
                  onClick={() => {
                    pulseHaptics([60, 30, 90]);
                    socketRef.current?.emit('turn:roll_dice');
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-amber-400 to-orange-500 py-2.5 text-sm font-black text-slate-950 shadow-lg active:scale-95 cursor-pointer animate-pulse"
                >
                  <Dices className="w-5 h-5" />
                  הטל 2 קוביות (2d6)!
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-black text-emerald-300">
                    <span>🌟 שלב 2: פעולות קפטן ({Math.ceil(snapshot.turnTimer)}ש׳)</span>
                    {snapshot.lastDiceRoll && (
                      <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-200">
                        🎲 {snapshot.lastDiceRoll.d1}+{snapshot.lastDiceRoll.d2}={snapshot.lastDiceRoll.total}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => {
                      pulseHaptics(35);
                      socketRef.current?.emit('turn:end');
                    }}
                    className="flex items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-black text-slate-950 active:scale-95 cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    סיים תור
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                  {(
                    [
                      ['1. הפלג במכ״ם', snapshot.turnActions.moved],
                      ['2. בנה/סחור', snapshot.turnActions.builtOrTraded],
                      ['3. ירה תותחים', snapshot.turnActions.fired],
                    ] as const
                  ).map(([label, done]) => (
                    <span
                      key={label}
                      className={`flex items-center gap-1 ${done ? 'text-emerald-300' : 'text-slate-300'}`}
                    >
                      {done ? <CheckCircle2 className="w-3 h-3" /> : <Circle className="w-2.5 h-2.5 opacity-60" />}
                      {label}
                    </span>
                  ))}
                </div>
              </div>
            )
          ) : (
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-200">
                ⏳ תורו של{' '}
                <span className="font-black text-amber-300">{activeTurnPlayer.name}</span>
                <span className="text-[10px] text-cyan-300 mr-1.5">
                  ({snapshot.turnStep === 'ROLL_DICE' ? 'מטיל קוביות' : 'פעולות'})
                </span>
              </span>
              <span className="font-mono text-[11px] font-bold text-cyan-300">
                {Math.ceil(snapshot.turnTimer)}ש׳
              </span>
            </div>
          )}
        </div>
      )}

      {/* Bullet-Time Urgent Interrupt Banner */}
      {isBulletTime && snapshot.interrupt && (
        <div className="shrink-0 bg-gradient-to-l from-red-900 via-amber-800 to-red-900 px-3 py-2 border-b border-amber-400/60 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Zap className="w-5 h-5 text-amber-300 animate-bounce shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-black text-amber-200 truncate">
                  {snapshot.interrupt.headlineHe} ({snapshot.interrupt.timeRemaining.toFixed(1)}s)
                </div>
                <div className="text-[11px] text-white/90 truncate">{snapshot.interrupt.subtitleHe}</div>
              </div>
            </div>
            <button
              onClick={() => socketRef.current?.emit('interrupt:pass')}
              className="shrink-0 rounded-xl bg-slate-950/80 border border-white/25 px-3 py-1.5 text-xs font-bold text-white active:scale-95 cursor-pointer"
            >
              המשך
            </button>
          </div>
          {snapshot.interrupt.stack.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {snapshot.interrupt.stack.map((entry, idx) => (
                <span
                  key={entry.id}
                  className="rounded-lg bg-slate-950/80 border border-amber-400/40 px-2 py-0.5 text-[10px] font-bold text-amber-100"
                >
                  #{idx + 1} {entry.playerName}: {CHAOS_CARDS[entry.cardId].nameHe}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* === LOBBY ADMIN & CAPTAIN PICKER CARD === */}
        {snapshot.phase === 'LOBBY' && (
          <div className="rounded-2xl border border-amber-400/35 bg-slate-900/85 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-amber-300">
                לובי חדר {snapshot.roomCode} • ספינת האימונים פעילה על הטלוויזיה!
              </span>
              <span className="text-xs text-cyan-300 font-bold">{snapshot.players.length}/6 שחקנים</span>
            </div>

            {me.isAdmin && (
              <div className="space-y-2 border-t border-white/10 pt-2.5">
                <div className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                  <Crown className="w-4 h-4" /> שליטת מנהל החדר (אוטומטי)
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    onClick={() =>
                      socketRef.current?.emit('admin:set_expansions', {
                        captainsEnabled: !snapshot.expansions.captainsEnabled,
                      })
                    }
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
                      snapshot.expansions.captainsEnabled
                        ? 'border-purple-400 bg-purple-950/70 text-purple-100'
                        : 'border-white/15 bg-white/5 text-slate-300'
                    }`}
                  >
                    <span>הרחבה בסיסית: קפטנים אגדיים</span>
                    <span>{snapshot.expansions.captainsEnabled ? 'פעיל ✓' : 'כבוי'}</span>
                  </button>

                  <button
                    onClick={() =>
                      socketRef.current?.emit('admin:set_expansions', {
                        chaosDeckEnabled: !snapshot.expansions.chaosDeckEnabled,
                      })
                    }
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
                      snapshot.expansions.chaosDeckEnabled
                        ? 'border-fuchsia-400 bg-fuchsia-950/70 text-fuchsia-100'
                        : 'border-white/15 bg-white/5 text-slate-300'
                    }`}
                  >
                    <span>תוספת מתקדמת: כאוס מוחלט (קראקן)</span>
                    <span>{snapshot.expansions.chaosDeckEnabled ? 'פעיל ✓' : 'כבוי'}</span>
                  </button>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => socketRef.current?.emit('admin:start_match')}
                    disabled={snapshot.players.length < 2}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-l from-amber-500 to-orange-500 py-2.5 text-sm font-black text-slate-950 disabled:opacity-40 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    התחל משחק!
                  </button>
                  <button
                    onClick={() => socketRef.current?.emit('admin:add_bot')}
                    disabled={snapshot.players.length >= 6}
                    className="flex items-center gap-1 rounded-xl border border-cyan-400/40 bg-cyan-950/60 px-3 py-2.5 text-xs font-bold text-cyan-200 cursor-pointer"
                  >
                    <Bot className="w-4 h-4" />
                    +בוט
                  </button>
                  <button
                    onClick={() => socketRef.current?.emit('admin:randomize_map')}
                    className="flex items-center gap-1 rounded-xl border border-amber-400/40 bg-amber-950/60 px-2.5 py-2.5 text-xs font-bold text-amber-200 cursor-pointer"
                    title="הגרל מפה מחדש"
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Captain Selector when Extension 1 is enabled */}
            {snapshot.expansions.captainsEnabled && (
              <div className="border-t border-white/10 pt-2.5">
                <div className="text-xs font-bold text-purple-300 mb-2">בחר קפטן אגדי:</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {CAPTAIN_LIST.map((cap) => {
                    const selected = me.captainId === cap.id;
                    return (
                      <button
                        key={cap.id}
                        onClick={() => {
                          pulseHaptics(30);
                          socketRef.current?.emit('player:select_captain', { captainId: cap.id });
                        }}
                        className={`rounded-xl border p-2 text-right transition cursor-pointer ${
                          selected
                            ? 'border-amber-400 bg-amber-950/60 text-white'
                            : 'border-white/10 bg-slate-950/70 text-slate-300'
                        }`}
                      >
                        <div className="relative h-28 overflow-hidden rounded-lg bg-gradient-to-b from-[#2a3b4a] to-[#0d1520]">
                          <img src={`/art/captain_${cap.id}.png`} alt="" loading="lazy" className="absolute inset-x-0 bottom-0 mx-auto h-full object-contain object-bottom" />
                          {selected && <span className="absolute top-1 left-1 rounded-full bg-amber-400 px-1.5 text-[10px] font-black text-slate-950">✓ נבחר</span>}
                        </div>
                        <div className="mt-1 font-display text-sm font-black text-amber-100">{cap.nameHe}</div>
                        <div className="text-[10px] italic text-amber-300/80">{cap.titleHe}</div>
                        <div className="text-[10px] opacity-80 leading-tight mt-0.5">{cap.perkHe}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* === TAB 1: LIVE MINI-RADAR & BROADSIDE CONTROLS === */}
        {activeTab === 'nav' && (
          <div className="space-y-3">
            <div className="rounded-2xl border border-cyan-400/30 bg-slate-950/90 p-2.5">
              <div className="flex items-center justify-between text-xs text-cyan-200 mb-1.5 px-1">
                <span className="font-bold">מכ״ם ימי חי — גע בכל נקודה להפלגה</span>
                <span className="text-[11px] text-amber-300">
                  {myShip?.downwindBoost ? '💨 רוח גבית +25%!' : '🧭 נווט עם הרוח'}
                </span>
              </div>

              <svg
                viewBox={`-${WORLD_RADIUS} -${WORLD_RADIUS} ${WORLD_RADIUS * 2} ${WORLD_RADIUS * 2}`}
                onPointerDown={handleRadarTap}
                style={{ touchAction: 'none' }}
                className="w-full max-w-[330px] aspect-square mx-auto rounded-full border-2 border-cyan-400/40 bg-[radial-gradient(circle,#0b4c6f_0%,#041b2d_78%)] shadow-inner cursor-crosshair"
              >
                {/* Radar rings */}
                <circle cx={0} cy={0} r={WORLD_RADIUS * 0.35} fill="none" stroke="rgba(34,211,238,0.16)" strokeWidth={1.2} />
                <circle cx={0} cy={0} r={WORLD_RADIUS * 0.7} fill="none" stroke="rgba(34,211,238,0.16)" strokeWidth={1.2} />

                {/* Islands */}
                {snapshot.islands.map((isl) => {
                  const resIcon =
                    isl.resourceType === 'gold'
                      ? '🪙'
                      : isl.resourceType === 'wood'
                        ? '🪵'
                        : isl.resourceType === 'iron'
                          ? '⚙️'
                          : '🥃';
                  return (
                    <g key={isl.id}>
                      {isl.beaconTimer > 0 && (
                        <circle
                          cx={isl.x}
                          cy={isl.z}
                          r={isl.radius + 7}
                          fill="none"
                          stroke="#fbbf24"
                          strokeWidth={2.5}
                        />
                      )}
                      {isl.blockadedBy && (
                        <circle
                          cx={isl.x}
                          cy={isl.z}
                          r={isl.radius + 5}
                          fill="none"
                          stroke="#ef4444"
                          strokeWidth={2}
                          strokeDasharray="4 3"
                        />
                      )}
                      <circle
                        cx={isl.x}
                        cy={isl.z}
                        r={isl.radius}
                        fill={isl.ownerColor ?? '#64748b'}
                        fillOpacity={0.84}
                        stroke={isl.beaconTimer > 0 ? '#fde047' : '#ebd294'}
                        strokeWidth={isl.upgrades.wallLevel > 0 ? 3 : 1.5}
                      />
                      <text
                        x={isl.x}
                        y={isl.z + 2.5}
                        textAnchor="middle"
                        fontSize="7.5"
                        fontWeight="900"
                        fill="#fff7d6"
                        style={{ pointerEvents: 'none' }}
                      >
                        {resIcon}{isl.diceToken}
                      </text>
                      <text
                        x={isl.x}
                        y={isl.z + isl.radius + 7.5}
                        textAnchor="middle"
                        fontSize="5.8"
                        fontWeight="700"
                        fill="#e2e8f0"
                        style={{ pointerEvents: 'none' }}
                      >
                        {isl.name}
                      </text>
                    </g>
                  );
                })}

                {/* Active Kraken Marker */}
                {snapshot.kraken.active && (
                  <g transform={`translate(${snapshot.kraken.x}, ${snapshot.kraken.z})`}>
                    <circle r={12} fill="rgba(217,70,239,0.22)" stroke="#e879f9" strokeWidth={2} strokeDasharray="3 2" />
                    <text y={3.5} textAnchor="middle" fontSize="11" style={{ pointerEvents: 'none' }}>
                      🐙
                    </text>
                  </g>
                )}

                {/* Loot Crates */}
                {snapshot.lootCrates.map((cr) => (
                  <rect
                    key={cr.id}
                    x={cr.x - 2.5}
                    y={cr.z - 2.5}
                    width={5}
                    height={5}
                    fill="#fbbf24"
                  />
                ))}

                {/* My Waypoint Line & Pin */}
                {myShip?.targetWaypoint && (
                  <>
                    <line
                      x1={myShip.x}
                      y1={myShip.z}
                      x2={myShip.targetWaypoint.x}
                      y2={myShip.targetWaypoint.z}
                      stroke="#22d3ee"
                      strokeWidth={1.6}
                      strokeDasharray="4 3"
                    />
                    <circle
                      cx={myShip.targetWaypoint.x}
                      cy={myShip.targetWaypoint.z}
                      r={4}
                      fill="none"
                      stroke="#22d3ee"
                      strokeWidth={2}
                    />
                  </>
                )}

                {/* All Ships */}
                {snapshot.ships.map((s) => {
                  const isMe = s.playerId === me.id;
                  return (
                    <g key={s.id} transform={`translate(${s.x}, ${s.z})`}>
                      <circle
                        r={isMe ? 5.5 : 4.2}
                        fill={s.factionColor}
                        stroke={isMe ? '#ffffff' : '#0f172a'}
                        strokeWidth={isMe ? 2.2 : 1.2}
                      />
                      <text
                        y={-7.5}
                        textAnchor="middle"
                        fontSize="5.2"
                        fontWeight="800"
                        fill={isMe ? '#fef08a' : '#cbd5e1'}
                        style={{ pointerEvents: 'none' }}
                      >
                        {isMe ? 'אתה' : s.name.split(' ')[0]}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Tactile Combat & Helm Buttons */}
            <div className={`grid grid-cols-3 gap-2 ${!canAct ? 'opacity-45 pointer-events-none' : ''}`}>
              <button
                disabled={!canAct}
                onClick={() => {
                  pulseHaptics([70, 30, 50]);
                  socketRef.current?.emit('ship:fire_broadside', { side: 'auto' });
                }}
                className="col-span-3 flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-red-600 to-orange-500 py-4 text-lg font-black text-white shadow-xl active:scale-95 transition cursor-pointer"
              >
                <Flame className="w-6 h-6" />
                אש תותחים! (מטח אוטומטי)
              </button>

              <button
                disabled={!canAct}
                onClick={() => {
                  pulseHaptics(35);
                  socketRef.current?.emit('ship:toggle_anchor');
                }}
                className={`flex items-center justify-center gap-1.5 rounded-xl border py-3 text-xs font-black active:scale-95 cursor-pointer ${
                  myShip?.anchored
                    ? 'border-amber-400 bg-amber-950/80 text-amber-200'
                    : 'border-white/15 bg-slate-900 text-slate-200'
                }`}
              >
                <Anchor className="w-4 h-4" />
                {myShip?.anchored ? 'הרם עוגן' : 'הטל עוגן'}
              </button>

              <button
                disabled={!canAct}
                onClick={() => {
                  pulseHaptics([40, 20, 70]);
                  socketRef.current?.emit('ship:sprint');
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-950/70 py-3 text-xs font-black text-cyan-100 active:scale-95 cursor-pointer"
              >
                <Wind className="w-4 h-4" />
                האצת רום (5)
              </button>

              <button
                disabled={!canAct}
                onClick={() => {
                  pulseHaptics(35);
                  socketRef.current?.emit('ship:fire_broadside', { side: 'port' });
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-red-400/30 bg-red-950/60 py-3 text-xs font-black text-red-200 active:scale-95 cursor-pointer"
              >
                <Crosshair className="w-4 h-4" />
                ירי דופן
              </button>
            </div>

            {/* Compact Live Log Ticker for Phone-Only Play */}
            {snapshot.logs.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 space-y-1">
                {snapshot.logs.slice(0, 2).map((l) => (
                  <div key={l.id} className="text-[11px] text-slate-200 truncate">
                    • {l.textHe}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* === TAB 2: IKARIAM ISLAND BUILDING & FORTIFICATIONS === */}
        {activeTab === 'build' && (
          <div className="space-y-2.5">
            {myIslands.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/60 p-6 text-center text-sm text-slate-300">
                עדיין אין לך איים! הפלג ליד אי פנוי במכ״ם כדי לכבוש אותו ולבנות חומות ומגדלי תותחים.
              </div>
            ) : (
              myIslands.map((isl) => {
                const pwr = ISLAND_POWERS[isl.powerId];
                return (
                <div
                  key={isl.id}
                  className="rounded-2xl border border-emerald-400/30 bg-slate-900/85 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-black text-sm text-white">
                      {isl.name} <span className="text-amber-300 font-mono text-xs">(🎲 {isl.diceToken})</span>
                    </div>
                    <span className="rounded-lg bg-emerald-500/20 px-2 py-0.5 text-xs font-bold text-emerald-300">
                      משאב: {RESOURCE_LABELS_HE[isl.resourceType]}
                    </span>
                  </div>
                  <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 px-2.5 py-1.5 text-[11px] text-amber-200">
                    <span className="font-black">{pwr.icon} {pwr.nameHe}:</span> {pwr.descHe}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['wall', 'חומת אבן', isl.upgrades.wallLevel, Shield],
                        ['tower', 'מגדל תותחים', isl.upgrades.towerLevel, Castle],
                        ['port', 'נמל ומנסרה', isl.upgrades.portLevel, Hammer],
                      ] as const
                    ).map(([kind, label, lvl, Icon]) => {
                      const c = UPGRADE_COSTS[kind];
                      return (
                        <button
                          key={kind}
                          disabled={lvl >= 2 || !canAct || snapshot.phase !== 'PLAYING'}
                          onClick={() => {
                            pulseHaptics([50, 30, 70]);
                            socketRef.current?.emit('island:upgrade', {
                              islandId: isl.id,
                              upgrade: kind,
                            });
                          }}
                          className="rounded-xl border border-white/15 bg-slate-950/90 p-2 text-center hover:border-amber-400/60 disabled:opacity-40 active:scale-95 cursor-pointer"
                        >
                          <Icon className="w-4 h-4 mx-auto text-amber-300 mb-1" />
                          <div className="text-[11px] font-black text-white">{label}</div>
                          <div className="text-[10px] text-cyan-300">רמה {lvl}/2</div>
                          <div className="text-[9px] text-slate-400 mt-0.5">
                            🪵{c.wood} ⚙️{c.iron} 🪙{c.gold}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                );
              })
            )}
          </div>
        )}

        {/* === TAB 3: TORTUGA TRADING === */}
        {activeTab === 'trade' && (
          <div className="space-y-3">
            {/* Incoming Trade Offers */}
            {(privateState?.pendingIncomingTrades ?? []).map((tr) => (
              <div
                key={tr.id}
                className="rounded-2xl border-2 border-amber-400 bg-amber-950/50 p-3.5 space-y-2"
              >
                <div className="text-xs font-black text-amber-200">
                  הצעת סחר נכנסת מ-{tr.fromPlayerName}!
                </div>
                <div className="text-xs text-white">
                  תקבל: {Object.entries(tr.offer).map(([k, v]) => `${v} ${RESOURCE_LABELS_HE[k as ResourceType]}`).join(', ')}
                  {' • '}
                  תיתן: {Object.entries(tr.request).map(([k, v]) => `${v} ${RESOURCE_LABELS_HE[k as ResourceType]}`).join(', ')}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => socketRef.current?.emit('trade:respond', { tradeId: tr.id, accept: true })}
                    className="flex-1 rounded-xl bg-emerald-500 py-2 text-xs font-black text-slate-950 cursor-pointer"
                  >
                    קבל עסקה (טורטוגה)
                  </button>
                  <button
                    onClick={() => socketRef.current?.emit('trade:respond', { tradeId: tr.id, accept: false })}
                    className="flex-1 rounded-xl bg-red-900/80 py-2 text-xs font-bold text-red-100 cursor-pointer"
                  >
                    דחה
                  </button>
                </div>
              </div>
            ))}

            {/* Propose Trade Form */}
            <div className="rounded-2xl border border-white/15 bg-slate-900/85 p-3.5 space-y-3">
              <div className="text-xs font-black text-amber-200 flex items-center gap-1.5">
                <Handshake className="w-4 h-4" /> שלח הצעת סחר בטורטוגה (20 תמורת 20)
              </div>
              <select
                value={tradePartnerId || rivals[0]?.id || ''}
                onChange={(e) => setTradePartnerId(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs font-bold text-white"
              >
                {rivals.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">אני מציע (20):</label>
                  <select
                    value={offerRes}
                    onChange={(e) => setOfferRes(e.target.value as ResourceType)}
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  >
                    {(['wood', 'iron', 'rum', 'gold'] as ResourceType[]).map((rt) => (
                      <option key={rt} value={rt}>
                        {RESOURCE_LABELS_HE[rt]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">אני מבקש (20):</label>
                  <select
                    value={requestRes}
                    onChange={(e) => setRequestRes(e.target.value as ResourceType)}
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  >
                    {(['wood', 'iron', 'rum', 'gold'] as ResourceType[]).map((rt) => (
                      <option key={rt} value={rt}>
                        {RESOURCE_LABELS_HE[rt]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                disabled={rivals.length === 0 || !canAct || snapshot.phase !== 'PLAYING'}
                onClick={() => {
                  const target = tradePartnerId || rivals[0]?.id;
                  if (!target) return;
                  pulseHaptics(40);
                  socketRef.current?.emit('trade:propose', {
                    toPlayerId: target,
                    offer: { [offerRes]: 20 } as Partial<Resources>,
                    request: { [requestRes]: 20 } as Partial<Resources>,
                  });
                }}
                className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-black text-slate-950 disabled:opacity-40 cursor-pointer"
              >
                שלח הצעת סחר!
              </button>
            </div>
          </div>
        )}

        {/* === TAB 4: MOTION SPRING-PHYSICS CHAOS CARD HAND === */}
        {activeTab === 'cards' && (
          <div className="space-y-3">
            {rivals.length > 0 && (
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-slate-900/80 px-3 py-2">
                <span className="text-xs font-bold text-slate-300 shrink-0">יעד לחבלה:</span>
                <select
                  value={selectedTargetId || rivals[0]?.id || ''}
                  onChange={(e) => setSelectedTargetId(e.target.value)}
                  className="flex-1 bg-transparent text-xs font-black text-amber-300 outline-none"
                >
                  {rivals.map((r) => (
                    <option key={r.id} value={r.id} className="bg-slate-950 text-white">
                      {r.name} (🏆{r.infamy})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <AnimatePresence>
              {(privateState?.hand ?? []).length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/60 p-6 text-center text-xs text-slate-300">
                  היד שלך ריקה! בתחילת כל מחזור של 60 שניות תקבל קלף כאוס חדש.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {(privateState?.hand ?? []).map((inst) => {
                    const card = CHAOS_CARDS[inst.cardId];
                    return (
                      <motion.div
                        key={inst.instanceId}
                        layout
                        initial={{ y: 24, opacity: 0, scale: 0.94 }}
                        animate={{ y: 0, opacity: 1, scale: 1 }}
                        exit={{ y: -30, opacity: 0, scale: 0.85 }}
                        transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                        className="overflow-hidden rounded-xl border-[3px] shadow-xl"
                        style={{ borderColor: card.accentColor, background: 'linear-gradient(to bottom,#f6e7bf,#d9bd7e)' }}
                      >
                        <div className="relative h-28 bg-gradient-to-b from-[#2a3b4a] to-[#0d1520]">
                          <img
                            src={`/art/card_${inst.cardId}.jpg`}
                            alt=""
                            loading="lazy"
                            onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')}
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-3 pb-1.5 pt-6">
                            <div className="font-display text-base font-black text-amber-100 flex items-center gap-1.5">
                              {card.isExpansion && <Skull className="w-4 h-4 text-fuchsia-300" />}
                              {card.nameHe}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-start justify-between gap-2 p-3 text-[#3b2a17]">
                          <div>
                            <p className="text-xs font-bold">{card.descriptionHe}</p>
                            <p className="text-[11px] italic mt-1 text-[#6b4a22]">{card.flavorHe}</p>
                          </div>
                          <button
                            onClick={() => {
                              pulseHaptics([80, 40, 120]);
                              socketRef.current?.emit('card:play', {
                                instanceId: inst.instanceId,
                                targetPlayerId: selectedTargetId || rivals[0]?.id,
                              });
                            }}
                            className="shrink-0 rounded-xl px-3.5 py-2.5 text-xs font-black text-slate-950 shadow-lg active:scale-90 transition cursor-pointer"
                            style={{ backgroundColor: card.accentColor }}
                          >
                            השלך!
                          </button>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* === TAB 5: STANDALONE BOARD, STANDINGS, TITLES & LIVE LOG === */}
        {activeTab === 'board' && (
          <div className="space-y-3">
            {/* Leaderboard */}
            <div className="rounded-2xl border border-amber-400/35 bg-slate-900/85 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-black text-amber-300">
                <span className="flex items-center gap-1.5">
                  <Trophy className="w-4 h-4" />
                  טבלת התהילה (יעד: {VICTORY_INFAMY})
                </span>
                <span className="text-[11px] text-cyan-300">
                  סבב #{snapshot.cycleNumber} • תור #{snapshot.turnNumber}
                </span>
              </div>
              <div className="space-y-1.5">
                {[...snapshot.players]
                  .sort((a, b) => b.infamy - a.infamy)
                  .map((p) => {
                    const ship = snapshot.ships.find((s) => s.playerId === p.id);
                    const isTurn = snapshot.phase === 'PLAYING' && snapshot.turnPlayerId === p.id;
                    return (
                      <div
                        key={p.id}
                        className={`rounded-xl border px-3 py-2 text-xs ${
                          isTurn
                            ? 'border-amber-400/70 bg-amber-950/40'
                            : 'border-white/10 bg-slate-950/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: p.factionColor }}
                            />
                            <span className="font-bold text-white truncate">{p.name}</span>
                            {isTurn && (
                              <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                                תור פעיל
                              </span>
                            )}
                          </div>
                          <span className="font-black text-amber-300">
                            🏆 {p.infamy}/{VICTORY_INFAMY}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-300">
                          <span>🏝️ {p.islandsOwned} • 🏰 {p.upgradesBuilt} • ⚔️ {p.kills}</span>
                          <span>❤️ {Math.round(ship?.hp ?? 0)}/{ship?.maxHp ?? 100}</span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Dynamic Titles */}
            <div className="rounded-2xl border border-white/15 bg-slate-900/85 p-3.5 space-y-1.5">
              <div className="text-xs font-black text-cyan-300">תארים דינמיים (+2 תהילה)</div>
              {(
                [
                  ['terrorOfTheSeas', TITLE_LABELS_HE.terrorOfTheSeas.name],
                  ['rulerOfArchipelago', TITLE_LABELS_HE.rulerOfArchipelago.name],
                  ['masterBuilder', TITLE_LABELS_HE.masterBuilder.name],
                ] as const
              ).map(([key, label]) => {
                const holder = snapshot.players.find((pl) => pl.id === snapshot.titles[key]);
                return (
                  <div key={key} className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">{label}</span>
                    <span className="font-bold text-amber-300">{holder ? holder.name : 'פנוי'}</span>
                  </div>
                );
              })}
            </div>

            {/* All Islands Overview */}
            <div className="rounded-2xl border border-emerald-400/25 bg-slate-900/85 p-3.5 space-y-2">
              <div className="text-xs font-black text-emerald-300">איי הארכיפלג (קוביות וכוחות)</div>
              <div className="space-y-1.5">
                {snapshot.islands.map((isl) => {
                  const pwr = ISLAND_POWERS[isl.powerId];
                  return (
                    <div
                      key={isl.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/75 px-2.5 py-1.5 text-[11px] border border-white/10"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {pwr.icon} {isl.name}{' '}
                          <span className="text-amber-300 font-mono">(🎲 {isl.diceToken})</span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {RESOURCE_LABELS_HE[isl.resourceType]} • {pwr.nameHe}
                        </div>
                      </div>
                      <span
                        className="shrink-0 rounded-lg px-2 py-0.5 text-[10px] font-bold"
                        style={{
                          backgroundColor: isl.ownerColor ? `${isl.ownerColor}33` : 'rgba(100,116,139,0.25)',
                          color: isl.ownerColor ? '#fef08a' : '#cbd5e1',
                        }}
                      >
                        {isl.ownerName ?? 'פנוי'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Live Captain's Log */}
            <div className="rounded-2xl border border-white/15 bg-slate-900/85 p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-black text-amber-300">
                <ScrollText className="w-4 h-4" />
                יומן הקפטן החי
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {snapshot.logs.slice(0, 10).map((l) => (
                  <div key={l.id} className="text-[11px] text-slate-200 leading-snug">
                    • {l.textHe}
                  </div>
                ))}
              </div>
            </div>

            {/* Optional TV Link */}
            <a
              href={`/tv?room=${snapshot.roomCode}`}
              target="_blank"
              rel="noreferrer"
              className="w-full flex items-center justify-center gap-2 rounded-2xl border border-cyan-400/35 bg-cyan-950/50 py-2.5 text-xs font-bold text-cyan-200"
            >
              <Monitor className="w-4 h-4" />
              פתח תצוגת טלוויזיה (3D) בדפדפן
            </a>
          </div>
        )}

        {/* Full Victory Screen for All Players */}
        {snapshot.phase === 'VICTORY' && (
          <div className="rounded-3xl border-2 border-amber-400 bg-slate-950/95 p-5 text-center space-y-3 shadow-2xl">
            <Trophy className="w-12 h-12 text-amber-400 mx-auto animate-bounce" />
            <div className="text-xs font-bold text-cyan-300">שליט הארכיפלג החדש!</div>
            <div className="text-2xl font-black text-amber-200">
              {snapshot.players.find((p) => p.id === snapshot.winnerId)?.name ?? 'מנצח'}
            </div>
            <div className="space-y-1 text-right">
              {[...snapshot.players]
                .sort((a, b) => b.infamy - a.infamy)
                .map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-1.5 text-xs"
                  >
                    <span className="font-bold text-white">
                      #{idx + 1} {p.name}
                    </span>
                    <span className="font-black text-amber-300">🏆 {p.infamy}</span>
                  </div>
                ))}
            </div>
            {me.isAdmin && (
              <button
                onClick={() => socketRef.current?.emit('admin:reset_room')}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-amber-400 py-3 text-sm font-black text-slate-950 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                התחל משחק חדש מהנייד
              </button>
            )}
          </div>
        )}
      </main>

      {/* Bottom 5-Tab Mobile Navigation Drawer */}
      <nav className="shrink-0 grid grid-cols-5 border-t border-white/15 bg-slate-950/95 px-1 py-1.5">
        {(
          [
            ['nav', 'ניווט וקרב', Compass],
            ['build', 'בנייה', Hammer],
            ['trade', 'טורטוגה', Handshake],
            ['cards', `כאוס (${privateState?.hand.length ?? 0})`, Sparkles],
            ['board', 'לוח ויומן', Trophy],
          ] as const
        ).map(([key, label, Icon]) => {
          const active = activeTab === key;
          const highlightInterrupt = key === 'cards' && isBulletTime;
          return (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-bold transition cursor-pointer ${
                highlightInterrupt
                  ? 'bg-amber-500 text-slate-950 animate-pulse'
                  : active
                    ? 'bg-cyan-950/90 text-cyan-200'
                    : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* How to Win & Turn Flow Modal */}
      {showWinGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
          onClick={() => setShowWinGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-amber-400/50 bg-slate-950 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-amber-300">
                איך מנצחים? (יעד: {VICTORY_INFAMY} תהילה)
              </h3>
              <button
                onClick={() => setShowWinGuide(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              {WIN_CONDITIONS_HE.map((wc) => (
                <div
                  key={wc.label}
                  className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-xs"
                >
                  <span className="text-slate-100">
                    {wc.icon} {wc.label}
                  </span>
                  <span className="font-black text-amber-300">{wc.points}</span>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-cyan-400/30 bg-cyan-950/35 p-3 space-y-1 text-xs text-cyan-100">
              <div className="font-black text-cyan-300">מהלך כל תור (90 שניות):</div>
              <div>1. הפלג במכ״ם כדי לכבוש איים או להתקרב ליריב.</div>
              <div>2. בנה שדרוגים באיים שלך או סחור בטורטוגה.</div>
              <div>3. ירה מטח תותחים ולחץ על ״סיים תור״.</div>
              <div className="text-[11px] text-amber-200/90 pt-1">
                * כשפורץ קרב או סחר, כולם יכולים להשליך קלפי כאוס!
              </div>
            </div>

            <button
              onClick={() => setShowWinGuide(false)}
              className="w-full rounded-xl bg-amber-400 py-2.5 text-sm font-black text-slate-950 cursor-pointer"
            >
              הבנתי, חזרה לים!
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
