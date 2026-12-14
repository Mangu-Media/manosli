import { test, expect, type Page } from '@playwright/test';

/**
 * End-to-end proof for the manosli+ web player.
 *
 * Steps (each one is a labelled `test.step` so a failure names the stage):
 *   1. load /app
 *   2. play a track from the demo catalogue (the audio element reaches a
 *      playing state and currentTime advances)
 *   3. like that track
 *   4. reload and see the like persisted (localStorage `manosli.player.v1`
 *      plus the filled heart in the UI)
 *   5. open /studio
 *   6. zero uncaught page errors across the whole run
 *
 * The spec is read-only with respect to any backend: it never signs in or
 * creates an account. With no session token the player uses its
 * LocalStorageRepository and makes no `/api/*` calls, so the account-sync
 * backend (`/api/library/sync`) is not exercised and its availability does
 * not affect this test. Run against a deployed site with
 * `E2E_BASE_URL=https://... npx playwright test`.
 */

const PLAYER_STATE_KEY = 'manosli.player.v1';

// The player creates its <audio> with `new Audio()` and never attaches it to
// the DOM, so expose every instance on `window.__manosliAudio` from an init
// script that runs before the app's bundle.
const CAPTURE_AUDIO = `
  (() => {
    const instances = [];
    window.__manosliAudio = instances;
    const OrigAudio = window.Audio;
    function Audio(...args) {
      const el = new OrigAudio(...args);
      instances.push(el);
      return el;
    }
    Audio.prototype = OrigAudio.prototype;
    window.Audio = Audio;
  })();
`;

type AudioSnapshot = {
  count: number;
  src: string;
  paused: boolean;
  ended: boolean;
  currentTime: number;
  readyState: number;
  error: string | null;
};

declare global {
  interface Window {
    __manosliAudio?: HTMLAudioElement[];
  }
}

async function audioSnapshot(page: Page): Promise<AudioSnapshot> {
  return page.evaluate(() => {
    const list = window.__manosliAudio ?? [];
    const el = list[list.length - 1];
    return {
      count: list.length,
      src: el?.src ?? '',
      paused: el ? el.paused : true,
      ended: el ? el.ended : false,
      currentTime: el?.currentTime ?? 0,
      readyState: el?.readyState ?? 0,
      error: el?.error ? `${el.error.code}: ${el.error.message}` : null,
    };
  });
}

function likedIdsFromStorage(page: Page): Promise<string[] | null> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { likedTrackIds?: unknown };
      return Array.isArray(parsed.likedTrackIds) ? (parsed.likedTrackIds as string[]) : null;
    } catch {
      return null;
    }
  }, PLAYER_STATE_KEY);
}

// Every like button in the player renders the heart icon; the filled variant
// carries fill="currentColor" on the <svg>, the outline variant does not.
const HEART_PATH_PREFIX = 'M20.84 4.61';
const likeButtons = (page: Page) => page.locator(`button:has(svg path[d^="${HEART_PATH_PREFIX}"])`);

// TrackRow layout: row > [index, titleBlock > [title, artist], actions > [like, more, duration]].
// Anchor on the like button (only rows and the now-playing view have one) and
// walk up two levels to the row, then keep rows whose title matches.
const trackRow = (page: Page, title: string) =>
  likeButtons(page)
    .locator('xpath=ancestor::div[2]')
    .filter({ has: page.locator(`xpath=./div[1]/div[1][normalize-space()="${title.replace(/"/g, '')}"]`) })
    .first();

test.describe('manosli+ player', () => {
  test('play, like, persist across reload, open studio, no page errors', async ({ page, baseURL }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    await page.addInitScript(CAPTURE_AUDIO);

    let trackTitle = '';

    await test.step('1. load /app', async () => {
      const response = await page.goto('/app', { waitUntil: 'domcontentloaded' });
      expect(response, 'navigation response').not.toBeNull();
      expect(response!.status(), `GET ${baseURL}/app`).toBe(200);
      await expect(page).toHaveTitle(/manosli/i);
      // Home view of the player: the demo catalogue's chart is rendered.
      await expect(page.getByText('Top Charts', { exact: true })).toBeVisible();
      // No session → local mode: the LocalStorageRepository writes the
      // (debounced) initial state, including the demo's seeded likes.
      await expect
        .poll(async () => likedIdsFromStorage(page), { message: `${PLAYER_STATE_KEY} written` })
        .not.toBeNull();
      // The engine created its single detached audio element on mount.
      await expect.poll(async () => (await audioSnapshot(page)).count, { message: 'audio element created' }).toBeGreaterThan(0);
    });

    await test.step('2. play a track from the demo catalogue', async () => {
      const firstLike = likeButtons(page).first();
      await expect(firstLike).toBeVisible();
      const row = firstLike.locator('xpath=ancestor::div[2]');
      const title = row.locator('xpath=./div[1]/div[1]');
      trackTitle = (await title.textContent())?.trim() ?? '';
      expect(trackTitle, 'track title').not.toBe('');
      await title.click();

      await expect
        .poll(async () => (await audioSnapshot(page)).src, { message: 'audio src assigned' })
        .toMatch(/\/audio\/[^/]+\.mp3$/);
      await expect
        .poll(
          async () => {
            const a = await audioSnapshot(page);
            if (a.error) throw new Error(`audio error ${a.error} for ${a.src}`);
            return !a.paused && a.currentTime > 0;
          },
          { message: 'audio element playing with currentTime > 0', timeout: 20_000 },
        )
        .toBe(true);

      // currentTime keeps advancing (not a single tick).
      const t1 = (await audioSnapshot(page)).currentTime;
      await page.waitForTimeout(1_000);
      const t2 = (await audioSnapshot(page)).currentTime;
      expect(t2, 'currentTime advances').toBeGreaterThan(t1);

      // The now-playing bar shows the same track.
      await expect(page.getByText(trackTitle, { exact: true }).nth(1)).toBeVisible();
    });

    await test.step('3. like the track', async () => {
      const before = (await likedIdsFromStorage(page)) ?? [];
      const like = trackRow(page, trackTitle).locator(`button:has(svg path[d^="${HEART_PATH_PREFIX}"])`);
      await expect(like.locator('svg')).not.toHaveAttribute('fill', 'currentColor');
      await like.click();
      await expect(like.locator('svg')).toHaveAttribute('fill', 'currentColor');
      // Writes are debounced; wait for the serialized state to grow by one.
      await expect
        .poll(async () => (await likedIdsFromStorage(page))?.length ?? 0, { message: 'likedTrackIds persisted to localStorage' })
        .toBe(before.length + 1);
      const after = (await likedIdsFromStorage(page)) ?? [];
      const added = after.filter((id) => !before.includes(id));
      expect(added, 'exactly one new liked track id').toHaveLength(1);
    });

    let likedBeforeReload: string[] = [];
    await test.step('4. reload and see the like persisted', async () => {
      likedBeforeReload = (await likedIdsFromStorage(page)) ?? [];
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Top Charts', { exact: true })).toBeVisible();
      expect(await likedIdsFromStorage(page)).toEqual(likedBeforeReload);
      const like = trackRow(page, trackTitle).locator(`button:has(svg path[d^="${HEART_PATH_PREFIX}"])`);
      await expect(like.locator('svg')).toHaveAttribute('fill', 'currentColor');
    });

    await test.step('5. open /studio', async () => {
      const response = await page.goto('/studio', { waitUntil: 'domcontentloaded' });
      expect(response!.status(), `GET ${baseURL}/studio`).toBe(200);
      await expect(page.getByText('Artist Studio', { exact: true }).first()).toBeVisible();
    });

    await test.step('6. zero page errors', async () => {
      // Informational only: console errors (e.g. a failed optional request)
      // are reported but do not fail the run. Uncaught exceptions do.
      if (consoleErrors.length) {
        test.info().annotations.push({ type: 'console-errors', description: consoleErrors.join('\n') });
      }
      expect(pageErrors, 'uncaught page errors').toEqual([]);
    });
  });
});
