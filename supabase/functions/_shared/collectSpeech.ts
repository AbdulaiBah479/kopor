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
  let firstDone = false, secondDone = false;
  let finished = false;
  let grace: ReturnType<typeof setTimeout> | undefined;
  await new Promise<void>((resolve) => {
    const limit = setTimeout(finish, 15_000);
    function finish() {
      if (finished) return;
      finished = true;
      clearTimeout(limit);
      clearTimeout(grace);
      resolve();
    }

    function check() {
      if (finished) return;
      // Both primary listeners agree word for word. No need to wait on a stalled third.
      if (alt && w?.text && ready(alt) && alt.trim().toLowerCase() === w.text.trim().toLowerCase()) {
        finish();
        return;
      }
      // Keep the full cross-check window for a lone result or different transcripts.
      if (!grace && ((alt && ready(alt)) || (firstDone && secondDone && w?.text && ready(w.text)))) {
        grace = setTimeout(finish, 1500);
      }
    }
    const done = Promise.allSettled([
      first.then(value => { w = value; }).finally(() => { firstDone = true; check(); }),
      second.then(value => { alt = value; }).finally(() => { secondDone = true; check(); }),
      third.then(value => { krio = value; }),
    ]);
    void done.then(finish);
  });
  return [w, alt, krio] as [{ text: string; provider: string } | null, string | null, string | null];
}
