import { useEffect, useRef } from 'react';
import { createGame } from './game/createGame';
import { Sidebar } from './Sidebar';

export function GameScreen() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const game = createGame(hostRef.current!);
    return () => game.destroy(true);
  }, []);

  return (
    <div className="game">
      <div className="canvas-host" ref={hostRef} />
      <Sidebar />
    </div>
  );
}
