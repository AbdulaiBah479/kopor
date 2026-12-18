// Listeners run concurrently. Keep the normal ranking for responses inside the window.
// A clear preferred transcript gets a short grace period for cross-checks.
export async function collectSpeech(
  first: Promise<{ text: string; provider: string } | null>,
  second: Promise<string | null>,
  third: Promise<string | null>,
  ready: (text: string) => boolean,
) {
  let w: { text: string; provider: string } | null = null;
  let alt: string | null = null, krio: string | null = null;
  let finished = false;
  let grace: ReturnType<typeof setTimeout> | undefined;
  await new Promise<void>((resolve) => {
    const limit = setTimeout(finish, 15_000);
    function finish() {
      finished = true;
      clearTimeout(limit);
      clearTimeout(grace);
      resolve();
    }
    const done = Promise.allSettled([
      first.then((value) => { w = value; }),
      second.then((value) => {
        alt = value;
        if (!finished && value && ready(value)) grace = setTimeout(finish, 1500);
      }),
      third.then((value) => { krio = value; }),
    ]);
    void done.then(finish);
  });
  return [w, alt, krio] as [{ text: string; provider: string } | null, string | null, string | null];
}
