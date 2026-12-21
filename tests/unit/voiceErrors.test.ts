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
