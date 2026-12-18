import React from 'react';
import { TvGameView } from './tv/TvGameView';
import { GAME_VERSION } from '@corsairs/shared';
import { PlayControllerView } from './play/PlayControllerView';

export const App: React.FC = () => {
  const path = window.location.pathname;
  if (path.startsWith('/play')) {
    return (
      <>
        <PlayControllerView />
        <div className="fixed bottom-0 left-0 z-[999] px-1 text-[9px] text-white/40 pointer-events-none" dir="ltr">{GAME_VERSION}</div>
      </>
    );
  }
  // /tv and / open the live 3D WebGPU TV Main Screen
  return (
    <>
      <TvGameView />
      <div className="fixed bottom-0 left-0 z-[999] px-1 text-[10px] text-white/40 pointer-events-none" dir="ltr">{GAME_VERSION}</div>
    </>
  );
};

export default App;
