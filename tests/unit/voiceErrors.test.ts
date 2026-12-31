import { expect, it, vi } from 'vitest';
vi.stubGlobal('window', {});
const { voiceErrorKey } = await import('@/ai/voice');
vi.unstubAllGlobals();

it.each([
  ['Daily free AI limit reached on this network. Create a free Kopor account for more.', 'voice.dailyLimit'],
  ['Daily AI limit reached. Kopor will use offline mode until tomorrow.', 'voice.dailyLimit'],
  ['Voice service is busy. Please type instead.', 'voice.busy'],
])('explains %s', (message, key) => {
  expect(voiceErrorKey(new Error(message))).toBe(key);
});

it.each([
  [true, 'Failed to fetch', 'voice.unreachable'],
  [true, 'Failed to send a request to the Edge Function', 'voice.unreachable'],
  [true, 'network', 'voice.unreachable'],
  [true, 'Request timed out', 'voice.timeout'],
  [false, 'Failed to fetch', 'voice.needNet'],
])('online=%s with %s shows %s', (onLine, message, expected) => {
  vi.stubGlobal('navigator', { onLine });
  try {
    expect(voiceErrorKey(new Error(message))).toBe(expected);
  } finally {
    vi.unstubAllGlobals();
  }
});
