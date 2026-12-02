import { net, useNet } from './net';

/** Classic RPG textbox along the bottom of the map. E / Space / Enter or a click dismisses it. */
export function DialogBox() {
  const { dialog } = useNet();
  if (!dialog) return null;
  return (
    <button className="dialog-box" onClick={() => net.dismissDialog()} aria-live="polite">
      {dialog.title && <span className="dialog-title">{dialog.title}</span>}
      <span className="dialog-text">{dialog.text}</span>
      <span className="dialog-more" aria-hidden>
        ▼
      </span>
    </button>
  );
}
