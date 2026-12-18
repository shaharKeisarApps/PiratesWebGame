import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { HE_STRINGS, VICTORY_INFAMY } from '@corsairs/shared';
import { soundEngine } from '../audio/zzfx';

/** Full-screen adventure-game backdrop: painted key art, drifting fog, embers, captain portrait & title lockup. */
export const MenuBackdrop: React.FC<{
  children: React.ReactNode;
  compact?: boolean;
}> = ({ children, compact }) => {
  const embers = useMemo(
    () =>
      Array.from({ length: compact ? 14 : 28 }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        delay: Math.random() * 9,
        dur: 7 + Math.random() * 8,
        size: 2 + Math.random() * 3,
      })),
    [compact]
  );
  return (
    <div className="menu-root fixed inset-0 overflow-hidden bg-[#0a0f16]" dir="rtl">
      <div className="menu-bg absolute inset-0" style={{ backgroundImage: 'url(/art/menu-bg.jpg)' }} />
      <div className="absolute inset-0 menu-vignette" />
      <div className="menu-fog menu-fog-a" />
      <div className="menu-fog menu-fog-b" />
      {embers.map((e) => (
        <span
          key={e.id}
          className="menu-ember"
          style={{
            left: `${e.left}%`,
            width: e.size,
            height: e.size,
            animationDelay: `${e.delay}s`,
            animationDuration: `${e.dur}s`,
          }}
        />
      ))}
      <img
        src="/art/captain.png"
        alt=""
        draggable={false}
        className={`menu-captain absolute bottom-0 select-none pointer-events-none ${
          compact ? 'left-[-18%] h-[46%] opacity-90' : 'left-[3%] h-[88%]'
        }`}
      />
      <div className="absolute inset-0 flex flex-col items-center justify-center z-10 overflow-y-auto p-4">
        {children}
      </div>
      <div className="menu-waves" />
    </div>
  );
};

export const GameLogo: React.FC<{ small?: boolean }> = ({ small }) => (
  <motion.div
    initial={{ opacity: 0, y: -30, scale: 0.9 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={{ type: 'spring', stiffness: 90, damping: 14, delay: 0.15 }}
    className="text-center"
  >
    <div className="menu-anchor-emblem" aria-hidden>⚓</div>
    <h1 className={`menu-title ${small ? 'text-5xl' : 'text-7xl lg:text-8xl'}`}>{HE_STRINGS.GAME_TITLE}</h1>
    <div className="menu-subtitle">ספינות · קלפים · תהילה · ים של כאוס</div>
  </motion.div>
);

export const PlankButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'gold' | 'wood' }
> = ({ variant = 'wood', className = '', onClick, children, ...rest }) => (
  <button
    {...rest}
    onClick={(e) => {
      soundEngine.unlock();
      soundEngine.play('coin');
      onClick?.(e);
    }}
    className={`plank-btn ${variant === 'gold' ? 'plank-gold' : ''} ${className}`}
  >
    <span className="plank-rivet left-3" />
    <span className="plank-rivet right-3" />
    {children}
  </button>
);

export const ParchmentPanel: React.FC<{ title?: string; children: React.ReactNode; className?: string }> = ({
  title,
  children,
  className = '',
}) => (
  <motion.div
    initial={{ opacity: 0, y: 24 }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: 24 }}
    className={`parchment ${className}`}
  >
    {title && <h2 className="parchment-title">{title}</h2>}
    {children}
  </motion.div>
);

export const HowToPlayPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <ParchmentPanel title="📜 איך משחקים?" className="w-full max-w-md">
    <ol className="space-y-2 text-sm leading-relaxed text-[#3b2a17] list-decimal pr-5">
      <li>כל קפטן מקבל תור של 90 שניות. מתחילים בהטלת שתי קוביות — האיים עם המספר שיצא מניבים משאבים.</li>
      <li>בתור שלכם: הפליגו (לחצו על הרדאר), בנו ושדרגו, סחרו, ירו תותחים וכבשו איים.</li>
      <li>כשמתחיל קרב — זמן איטי! כל השחקנים יכולים לשחק קלפי כאוס כדי להפוך את הקערה.</li>
      <li>הטלת 7 מעירה את הקראקן. התרחקו מהמחוזות שלו!</li>
      <li className="font-bold">הראשון שמגיע ל-{VICTORY_INFAMY} נקודות תהילה מנצח! (איים, ספינות שהוטבעו, שדרוגים ותארים)</li>
    </ol>
    <PlankButton variant="gold" onClick={onClose} className="mt-4 w-full">
      הבנתי, ליציאה לים!
    </PlankButton>
  </ParchmentPanel>
);

/** TV opening screen. Dismissing it also unlocks audio (browser autoplay rule). */
export const TvMainMenu: React.FC<{ onStart: () => void }> = ({ onStart }) => {
  const [help, setHelp] = useState(false);
  return (
    <div className="fixed inset-0 z-[200]">
      <MenuBackdrop>
        <div className="flex flex-col items-center gap-8 lg:mr-[22%]">
          <GameLogo />
          <AnimatePresence mode="wait">
            {help ? (
              <HowToPlayPanel key="help" onClose={() => setHelp(false)} />
            ) : (
              <motion.div
                key="btns"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ delay: 0.5 }}
                className="flex flex-col gap-3 w-72"
              >
                <PlankButton variant="gold" onClick={onStart}>⚔️ הפליגו לקרב</PlankButton>
                <PlankButton onClick={() => setHelp(true)}>📜 איך משחקים?</PlankButton>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="menu-hint">מסך ראשי · סרקו את הקוד עם הטלפון כדי לגייס צוות</div>
        </div>
      </MenuBackdrop>
    </div>
  );
};
