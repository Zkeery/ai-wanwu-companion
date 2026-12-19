// Only send the companion id. The server always revalidates the selected quote.
const channel = 'companion-story-change';

export function notifyStoryChange(id: number) {
  if (typeof BroadcastChannel === 'undefined') return;
  const bus = new BroadcastChannel(channel);
  bus.postMessage(id);
  bus.close();
}

export function watchStoryChange(id: number, changed: () => void) {
  if (typeof BroadcastChannel === 'undefined') return;
  const bus = new BroadcastChannel(channel);
  bus.onmessage = event => { if (event.data === id) changed(); };
  return () => bus.close();
}
