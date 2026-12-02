import { useEffect, useRef } from 'react';
import { DialogBox } from './DialogBox';
import { createGame } from './game/createGame';
import { useNet } from './net';
import { Sidebar } from './Sidebar';

export function GameScreen() {
  const hostRef = useRef<HTMLDivElement>(null);
  const { status } = useNet();

  useEffect(() => {
    const game = createGame(hostRef.current!);
    return () => game.destroy(true);
  }, []);

  return (
    <div className="game">
      <div className="canvas-host" ref={hostRef}>
        <DialogBox />
        {status === 'reconnecting' && (
          <div className="reconnecting" role="status">
            <span className="blink">Reconnecting…</span>
          </div>
        )}
      </div>
      <Sidebar />
    </div>
  );
}
