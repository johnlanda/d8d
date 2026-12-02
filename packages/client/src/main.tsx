import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadSavedSession, net } from './net';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// A page refresh (or a laptop waking up) drops you straight back into your session.
const saved = loadSavedSession();
if (saved) net.connect({ t: 'resume', code: saved.code, token: saved.token });
