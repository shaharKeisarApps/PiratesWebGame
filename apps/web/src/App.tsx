import React from 'react';
import { TvGameView } from './tv/TvGameView';
import { PlayControllerView } from './play/PlayControllerView';

export const App: React.FC = () => {
  const path = window.location.pathname;
  if (path.startsWith('/play')) {
    return <PlayControllerView />;
  }
  // /tv and / open the live 3D WebGPU TV Main Screen
  return <TvGameView />;
};

export default App;
