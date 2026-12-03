import type { ChatLine, ClientView } from '@d8d/engine';

/** The whisper tag shown after the sender's name, or null for a group message. */
export function chatTag(
  line: ChatLine,
  view: Pick<ClientView, 'role' | 'playerId'>,
  names: Record<string, string>,
): string | null {
  if (line.to === 'all') return null;
  const mine =
    view.role === 'dm' ? line.from.role === 'dm' : line.from.role === 'player' && line.from.playerId === view.playerId;
  if (!mine) return 'whisper to you';
  return `whisper to ${line.to === 'dm' ? 'DM' : (names[line.to.playerId] ?? 'player')}`;
}
