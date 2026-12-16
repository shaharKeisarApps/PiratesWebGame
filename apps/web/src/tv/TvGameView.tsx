import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { motion, AnimatePresence } from 'motion/react';
import {
  CAPTAINS,
  CHAOS_CARDS,
  FloatingTextEvent,
  HE_STRINGS,
  RoomSnapshot,
  TITLE_LABELS_HE,
  VICTORY_INFAMY,
} from '@corsairs/shared';
import { ArchipelagoEngine, CameraMode } from './engine/ArchipelagoEngine';
import { createGameSocket, GameSocket } from '../net/socket';
import { soundEngine } from '../audio/zzfx';
import {
  Anchor,
  Compass,
  Crown,
  Globe,
  Moon,
  Play,
  RotateCcw,
  Ship,
  Skull,
  Sparkles,
  Sun,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
  Shield,
  ScrollText,
  Smartphone,
} from 'lucide-react';

interface ProjectedText extends FloatingTextEvent {
  screenX: number;
  screenY: number;
}

export const TvGameView: React.FC = () => {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ArchipelagoEngine | null>(null);
  const socketRef = useRef<GameSocket | null>(null);

  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [floatingTexts, setFloatingTexts] = useState<ProjectedText[]>([]);
  const [stats, setStats] = useState({ fps: 60, duskFactor: 0.12, windDeg: 25, backend: 'WebGPU' });
  const [cameraMode, setCameraMode] = useState<CameraMode>('overview');
  const [muted, setMuted] = useState(false);
  const [attachInput, setAttachInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!mountRef.current) return;
    const engine = new ArchipelagoEngine(
      mountRef.current,
      {
        onFloatingText: (evt) => {
          setFloatingTexts((prev) => [...prev.slice(-14), evt]);
          setTimeout(() => {
            setFloatingTexts((prev) => prev.filter((item) => item.id !== evt.id));
          }, 1250);
        },
        onStatsUpdate: (s) => setStats(s),
      },
      true
    );
    engineRef.current = engine;

    const socket = createGameSocket();
    socketRef.current = socket;

    const urlParams = new URLSearchParams(window.location.search);
    const activeRoomCodeRef = { current: (urlParams.get('room') || '').trim().toUpperCase() };

    socket.on('connect', () => {
      const existingCode = activeRoomCodeRef.current;
      if (existingCode) {
        socket.emit('tv:attach_room', { roomCode: existingCode }, (res) => {
          if (!res.ok) {
            socket.emit('tv:create_room', (created) => {
              activeRoomCodeRef.current = created.roomCode;
            });
          }
        });
      } else {
        socket.emit('tv:create_room', (created) => {
          activeRoomCodeRef.current = created.roomCode;
        });
      }
    });

    socket.on('room:snapshot', (snap) => {
      activeRoomCodeRef.current = snap.roomCode;
      setSnapshot(snap);
      engineRef.current?.applySnapshot(snap);
    });

    socket.on('vfx:event', (evt) => {
      engineRef.current?.triggerVfxEvent(evt);
    });

    socket.on('audio:cue', (cue) => {
      soundEngine.play(cue);
    });

    socket.on('room:error', (msg) => {
      setErrorMsg(msg);
      setTimeout(() => setErrorMsg(''), 3500);
    });

    return () => {
      socket.disconnect();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Generate QR code whenever roomCode or joinUrlBase changes
  useEffect(() => {
    if (!snapshot?.roomCode) return;
    const joinUrl = `${snapshot.joinUrlBase}/play?room=${snapshot.roomCode}`;
    QRCode.toDataURL(joinUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#041b2d', light: '#fdf7e3' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [snapshot?.roomCode, snapshot?.joinUrlBase]);

  const toggleAudio = () => {
    soundEngine.unlock();
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const toggleCamera = () => {
    const next: CameraMode = cameraMode === 'overview' ? 'ship_closeup' : 'overview';
    setCameraMode(next);
    engineRef.current?.setCameraMode(next);
  };

  const handleAttachExisting = (e: React.FormEvent) => {
    e.preventDefault();
    const code = attachInput.trim().toUpperCase();
    if (!code) return;
    socketRef.current?.emit('tv:attach_room', { roomCode: code }, (res) => {
      if (!res.ok) setErrorMsg(res.error ?? 'שגיאה בחיבור לחדר');
      else setAttachInput('');
    });
  };

  const sortedPlayers = [...(snapshot?.players ?? [])].sort((a, b) => b.infamy - a.infamy);
  const winner = snapshot?.players.find((p) => p.id === snapshot.winnerId);
  const isBulletTime = snapshot?.phase === 'INTERRUPT_BULLET_TIME' && snapshot.interrupt;

  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-[#041b2d] select-none"
      dir="rtl"
      onClick={() => soundEngine.unlock()}
    >
      {/* 3D Three.js r187 WebGPU / TSL Viewport */}
      <div
        ref={mountRef}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
      />

      {/* Bullet-Time Slow-Motion Dramatic Vignette */}
      <AnimatePresence>
        {isBulletTime && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-0 border-[10px] border-amber-500/50 bg-[radial-gradient(circle_at_center,transparent_45%,rgba(127,29,29,0.58)_100%)]"
          />
        )}
      </AnimatePresence>

      {/* Projected 3D-to-Screen Floating Hebrew Combat Text */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {floatingTexts.map((ft) => (
          <div
            key={ft.id}
            style={{ left: ft.screenX, top: ft.screenY, color: ft.color }}
            className={`floating-combat-text absolute font-black drop-shadow-[0_3px_8px_rgba(0,0,0,0.95)] ${
              ft.isCrit ? 'text-2xl tracking-wide' : 'text-lg'
            }`}
          >
            {ft.text}
          </div>
        ))}
      </div>

      {/* Top HUD Bar */}
      <header className="pointer-events-none absolute top-4 inset-x-5 flex items-start justify-between gap-4 z-20">
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-amber-400/35 bg-slate-950/75 px-4 py-2.5 backdrop-blur-md shadow-2xl">
          <Anchor className="w-7 h-7 text-amber-400 shrink-0" />
          <div>
            <h1 className="font-display text-2xl font-black text-amber-100 leading-none">
              {HE_STRINGS.GAME_TITLE}
            </h1>
            <div className="mt-1 flex items-center gap-2 text-xs text-cyan-200/90">
              <span className="font-bold text-amber-300">
                חדר: {snapshot?.roomCode ?? '....'}
              </span>
              <span>•</span>
              <span>
                {snapshot?.phase === 'LOBBY'
                  ? 'זירת אימונים חיה בלובי'
                  : `מחזור #${snapshot?.cycleNumber ?? 1} (${Math.ceil(snapshot?.cycleTimer ?? 60)}ש׳)`}
              </span>
            </div>
          </div>
        </div>

        {/* Telemetry + Camera + Audio Controls */}
        <div className="pointer-events-auto flex items-center gap-2.5">
          <div className="hidden md:flex items-center gap-3 rounded-2xl border border-white/15 bg-slate-950/75 px-4 py-2 text-xs font-bold backdrop-blur-md shadow-xl">
            <span className="text-emerald-300">
              {stats.backend} • {stats.fps} FPS
            </span>
            <span className="text-white/20">|</span>
            <span className="flex items-center gap-1 text-cyan-200">
              <Compass className="w-3.5 h-3.5 text-cyan-400" />
              רוח {stats.windDeg}°
            </span>
            <span className="text-white/20">|</span>
            <span className="flex items-center gap-1 text-amber-200">
              {stats.duskFactor > 0.45 ? (
                <Moon className="w-3.5 h-3.5 text-amber-300" />
              ) : (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              )}
              {stats.duskFactor > 0.45 ? 'בין ערביים' : 'אור יום'}
            </span>
          </div>

          <button
            onClick={toggleCamera}
            className="flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-slate-950/80 px-3 py-2 text-xs font-bold text-cyan-100 hover:bg-cyan-950/90 cursor-pointer backdrop-blur-md"
          >
            {cameraMode === 'ship_closeup' ? (
              <>
                <Globe className="w-4 h-4 text-cyan-300" />
                מבט על
              </>
            ) : (
              <>
                <Ship className="w-4 h-4 text-cyan-300" />
                מבט ספינה
              </>
            )}
          </button>

          <button
            onClick={toggleAudio}
            className="rounded-xl border border-white/20 bg-slate-950/80 p-2 text-amber-200 hover:bg-slate-900 cursor-pointer backdrop-blur-md"
            title={muted ? 'בטל השתקה' : 'השתק צלילים'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
          </button>

          {snapshot?.roomCode && (
            <a
              href={`/play?room=${snapshot.roomCode}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-950/80 px-3 py-2 text-xs font-bold text-amber-100 hover:bg-amber-900/90 backdrop-blur-md"
            >
              <Smartphone className="w-4 h-4 text-amber-300" />
              פתח שלט נייד
            </a>
          )}
        </div>
      </header>

      {/* Error Toast */}
      <AnimatePresence>
        {errorMsg && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="absolute top-20 left-1/2 -translate-x-1/2 z-50 rounded-xl border border-red-400/50 bg-red-950/90 px-5 py-2.5 text-sm font-bold text-red-100 shadow-2xl"
          >
            {errorMsg}
          </motion.div>
        )}
      </AnimatePresence>

      {/* === LOBBY PANEL (Compact translucent right rail so 3D practice arena stays visible!) === */}
      {snapshot?.phase === 'LOBBY' && (
        <aside className="absolute top-20 right-5 bottom-5 w-[355px] max-w-[92vw] z-20 flex flex-col gap-3 rounded-3xl border border-amber-400/35 bg-slate-950/82 p-5 backdrop-blur-xl shadow-2xl overflow-y-auto">
          <div className="flex items-center gap-4 border-b border-white/10 pb-4">
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="QR Code"
                className="w-28 h-28 rounded-2xl border-2 border-amber-300/60 bg-[#fdf7e3] p-1 shadow-lg shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="text-xs font-bold text-cyan-300">סרקו מהנייד להצטרפות</div>
              <div className="mt-1 font-mono text-4xl font-black tracking-[0.2em] text-amber-300">
                {snapshot.roomCode}
              </div>
              <div className="mt-1 text-[11px] text-slate-300 truncate" dir="ltr">
                {snapshot.joinUrlBase}/play
              </div>
              <p className="mt-1 text-[11px] text-emerald-300/90">
                הראשון שמצטרף מוכתר אוטומטית למנהל החדר 👑
              </p>
            </div>
          </div>

          {/* Connected Captains in Live Practice Arena */}
          <div>
            <div className="flex items-center justify-between text-xs font-bold text-slate-300 mb-2">
              <span>קפטנים בזירת האימונים ({snapshot.players.length}/6)</span>
              <span className="text-cyan-300">נווטו וירו כבר עכשיו!</span>
            </div>
            <div className="space-y-1.5">
              {snapshot.players.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 bg-white/5 px-3 py-4 text-center text-xs text-slate-300">
                  ממתין לקפטן הראשון שיסרוק את ה-QR או יצור חדר...
                </div>
              ) : (
                snapshot.players.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 ring-2 ring-white/30"
                        style={{ backgroundColor: p.factionColor }}
                      />
                      <span className="font-bold text-sm text-white truncate">{p.name}</span>
                      {p.isAdmin && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          <Crown className="w-3 h-3" /> מנהל
                        </span>
                      )}
                    </div>
                    {snapshot.expansions.captainsEnabled && p.captainId && (
                      <span className="text-[11px] font-bold text-purple-300">
                        {CAPTAINS[p.captainId].nameHe}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Layered Expansion Toggles (Basic Extension + Advanced Addition) */}
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="text-xs font-bold text-amber-200">הרחבות משחק (כבויות כברירת מחדל)</div>

            <button
              onClick={() =>
                socketRef.current?.emit('admin:set_expansions', {
                  captainsEnabled: !snapshot.expansions.captainsEnabled,
                })
              }
              className={`w-full flex items-center justify-between rounded-xl border px-3 py-2.5 text-right transition cursor-pointer ${
                snapshot.expansions.captainsEnabled
                  ? 'border-purple-400/60 bg-purple-950/60 text-purple-100'
                  : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <div>
                <div className="text-xs font-black flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-purple-300" />
                  הרחבה בסיסית: קפטנים אגדיים
                </div>
                <div className="text-[11px] opacity-80">6 קפטנים עם יכולת פסיבית ייחודית לכל אחד</div>
              </div>
              <span className="text-xs font-black">
                {snapshot.expansions.captainsEnabled ? 'פעיל' : 'כבוי'}
              </span>
            </button>

            <button
              onClick={() =>
                socketRef.current?.emit('admin:set_expansions', {
                  chaosDeckEnabled: !snapshot.expansions.chaosDeckEnabled,
                })
              }
              className={`w-full flex items-center justify-between rounded-xl border px-3 py-2.5 text-right transition cursor-pointer ${
                snapshot.expansions.chaosDeckEnabled
                  ? 'border-fuchsia-400/60 bg-fuchsia-950/60 text-fuchsia-100'
                  : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <div>
                <div className="text-xs font-black flex items-center gap-1.5">
                  <Skull className="w-3.5 h-3.5 text-fuchsia-300" />
                  תוספת מתקדמת: כאוס מוחלט
                </div>
                <div className="text-[11px] opacity-80">
                  מוסיף קראקן תלת-ממדי, מחלת ים, חילופי חביות ומפה מזויפת (כולל קפטנים)
                </div>
              </div>
              <span className="text-xs font-black">
                {snapshot.expansions.chaosDeckEnabled ? 'פעיל' : 'כבוי'}
              </span>
            </button>
          </div>

          {/* Start Match + Attach Phone-Created Room */}
          <div className="mt-auto space-y-2 pt-2">
            <button
              onClick={() => socketRef.current?.emit('admin:start_match')}
              disabled={snapshot.players.length < 2}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-amber-500 to-orange-500 py-3 text-base font-black text-slate-950 shadow-xl transition hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Play className="w-5 h-5 fill-current" />
              התחל משחק ({snapshot.players.length}/6)
            </button>

            <form onSubmit={handleAttachExisting} className="flex gap-1.5">
              <input
                value={attachInput}
                onChange={(e) => setAttachInput(e.target.value.toUpperCase())}
                placeholder="התחבר לקוד חדר מהנייד..."
                maxLength={4}
                className="flex-1 rounded-xl border border-white/15 bg-slate-900/90 px-3 py-1.5 text-xs text-white placeholder:text-slate-400 outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                className="rounded-xl border border-cyan-400/30 bg-cyan-950/70 px-3 py-1.5 text-xs font-bold text-cyan-200 hover:bg-cyan-900 cursor-pointer"
              >
                חבר טלוויזיה
              </button>
            </form>
          </div>
        </aside>
      )}

      {/* === PLAYING HUD: Dynamic Titles Leaderboard (Right Rail) === */}
      {snapshot && snapshot.phase !== 'LOBBY' && (
        <aside className="pointer-events-none absolute top-20 right-5 w-72 z-20 space-y-2.5">
          {/* Infamy Leaderboard */}
          <div className="rounded-2xl border border-amber-400/30 bg-slate-950/75 p-3.5 backdrop-blur-md shadow-2xl">
            <div className="flex items-center justify-between text-xs font-black text-amber-200 mb-2">
              <span className="flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-400" />
                טבלת התהילה (יעד: {VICTORY_INFAMY})
              </span>
            </div>
            <div className="space-y-1.5">
              {sortedPlayers.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl bg-white/5 px-2.5 py-1.5 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: p.factionColor }}
                    />
                    <span className="font-bold text-white truncate">{p.name}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] text-slate-300">🏝️{p.islandsOwned} ⚔️{p.kills}</span>
                    <span className="rounded-lg bg-amber-500/20 px-2 py-0.5 font-black text-amber-300">
                      {p.infamy}/{VICTORY_INFAMY}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 3 Live Catan-Style Titles (+2 Infamy each) */}
          <div className="rounded-2xl border border-white/15 bg-slate-950/70 p-3 backdrop-blur-md shadow-xl space-y-1.5">
            <div className="text-[11px] font-bold text-cyan-300">תארים דינמיים (+2 תהילה)</div>
            {(
              [
                ['terrorOfTheSeas', TITLE_LABELS_HE.terrorOfTheSeas.name],
                ['rulerOfArchipelago', TITLE_LABELS_HE.rulerOfArchipelago.name],
                ['masterBuilder', TITLE_LABELS_HE.masterBuilder.name],
              ] as const
            ).map(([key, label]) => {
              const holderId = snapshot.titles[key];
              const holder = snapshot.players.find((pl) => pl.id === holderId);
              return (
                <div key={key} className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">{label}</span>
                  <span className="font-bold text-amber-300">
                    {holder ? holder.name : 'פנוי'}
                  </span>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* === CAPTAIN'S LOG (Bottom Left) === */}
      {snapshot && snapshot.logs.length > 0 && (
        <section className="pointer-events-none absolute bottom-4 left-5 w-96 max-w-[44vw] z-20 rounded-2xl border border-white/15 bg-slate-950/72 p-3 backdrop-blur-md shadow-2xl">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300 mb-1.5">
            <ScrollText className="w-3.5 h-3.5" />
            יומן הקפטן החי
          </div>
          <div className="space-y-1 max-h-28 overflow-hidden">
            {snapshot.logs.slice(0, 4).map((l) => (
              <div
                key={l.id}
                className={`text-xs leading-snug ${
                  l.tone === 'chaos'
                    ? 'text-fuchsia-300 font-bold'
                    : l.tone === 'combat'
                      ? 'text-red-300 font-semibold'
                      : l.tone === 'title' || l.tone === 'victory'
                        ? 'text-amber-300 font-bold'
                        : l.tone === 'build'
                          ? 'text-emerald-300'
                          : 'text-slate-200'
                }`}
              >
                • {l.textHe}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* === 7-SECOND BULLET-TIME MUNCHKIN INTERRUPT OVERLAY === */}
      <AnimatePresence>
        {isBulletTime && snapshot?.interrupt && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            className="pointer-events-none absolute inset-x-0 top-24 z-30 flex flex-col items-center px-6"
          >
            <div className="rounded-3xl border-2 border-amber-400/80 bg-slate-950/90 px-8 py-4 text-center shadow-[0_0_60px_rgba(245,158,11,0.45)] backdrop-blur-xl">
              <div className="flex items-center justify-center gap-3">
                <Zap className="w-7 h-7 text-amber-400 animate-pulse" />
                <h2 className="font-display text-3xl font-black text-amber-300">
                  {snapshot.interrupt.headlineHe}
                </h2>
                <span className="rounded-2xl bg-red-600 px-3.5 py-1 font-mono text-2xl font-black text-white">
                  {Math.max(0, snapshot.interrupt.timeRemaining).toFixed(1)}s
                </span>
              </div>
              <p className="mt-1 text-sm font-bold text-slate-200">
                {snapshot.interrupt.subtitleHe} — השליכו קלפי כאוס מהנייד!
              </p>

              {/* Live LIFO Interrupt Card Stack */}
              {snapshot.interrupt.stack.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  {snapshot.interrupt.stack.map((entry, idx) => {
                    const card = CHAOS_CARDS[entry.cardId];
                    return (
                      <motion.div
                        key={entry.id}
                        initial={{ y: -30, scale: 0.7, opacity: 0 }}
                        animate={{ y: 0, scale: 1, opacity: 1 }}
                        transition={{ type: 'spring', stiffness: 360, damping: 22 }}
                        className="rounded-2xl border-2 bg-slate-900/95 px-4 py-2.5 text-right shadow-xl"
                        style={{ borderColor: card.accentColor }}
                      >
                        <div className="text-[10px] font-bold text-slate-400">
                          #{idx + 1} בערימה • {entry.playerName}
                        </div>
                        <div className="text-base font-black text-white">{card.nameHe}</div>
                        <div className="text-[11px] text-amber-200/90">{card.flavorHe}</div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* === VICTORY FIREWORKS & TROPHY CEREMONY === */}
      <AnimatePresence>
        {snapshot?.phase === 'VICTORY' && winner && (
          <motion.div
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/55 backdrop-blur-sm p-6"
          >
            <div className="max-w-lg w-full rounded-3xl border-2 border-amber-400 bg-slate-950/92 p-8 text-center shadow-[0_0_80px_rgba(251,191,36,0.45)]">
              <Trophy className="w-16 h-16 text-amber-400 mx-auto mb-3 animate-bounce" />
              <div className="text-sm font-bold text-cyan-300">שליט הארכיפלג החדש!</div>
              <h2 className="font-display text-4xl font-black text-amber-200 mt-1">
                {winner.name}
              </h2>
              <p className="mt-2 text-base font-bold text-white">
                ניצח עם {winner.infamy} נקודות תהילה • {winner.kills} הטבעות • {winner.islandsOwned} איים
              </p>

              <div className="mt-5 space-y-1.5 text-right">
                {sortedPlayers.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl bg-white/5 px-3.5 py-2 text-sm"
                  >
                    <span className="font-bold text-white">
                      #{idx + 1} {p.name}
                    </span>
                    <span className="font-black text-amber-300">{p.infamy} תהילה</span>
                  </div>
                ))}
              </div>

              <button
                onClick={() => socketRef.current?.emit('admin:reset_room')}
                className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-6 py-3 text-base font-black text-slate-950 hover:bg-amber-300 cursor-pointer"
              >
                <RotateCcw className="w-5 h-5" />
                משחק חדש בארכיפלג
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
