import { GameScreen } from './GameScreen';
import { Lobby } from './Lobby';
import { useNet } from './net';

export function App() {
  const { session, view } = useNet();
  return session && view ? <GameScreen /> : <Lobby />;
}
