import path from "node:path";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/* From an upload to a cut that plays, in every browser, on good days and bad
   ones. What each file name does is in pipeline.mjs. */

const PIPELINE = "http://localhost:8901";
const media = (name: string) => readFileSync(path.join(__dirname, "media", name));

const multiply = (page: Page) => page.getByRole("button", { name: /Multiply this ad/ });
const card = (page: Page) => page.locator("video").first().locator("xpath=..");
const large = (page: Page) => page.getByRole("dialog");

/** Choose a file. `from` is what is in it, `as` what it is called. */
async function choose(page: Page, as: string, from = "ad.mp4", mimeType = "video/mp4") {
  await page.goto("/dashboard");
  const input = page.locator("input[type=file]").first();
  await input.waitFor({ state: "attached" });
  // The page is only listening once it has come alive.
  await page.waitForFunction(() => {
    const el = document.querySelector("input[type=file]");
    return el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  });
  await input.setInputFiles({ name: as, mimeType, buffer: media(from) });
}

/** Upload, and wait for the cuts. Returns the job's id. */
async function make(page: Page, as: string): Promise<string> {
  await choose(page, as);
  const sent = page.waitForRequest((r) => /\/jobs\/job_\w+$/.test(r.url()));
  await multiply(page).click();
  const id = (await sent).url().split("/").pop() as string;
  await expect(page.getByRole("button", { name: "Enlarge" }).first()).toBeAttached();
  return id;
}

const seen = async (id: string) => (await fetch(`${PIPELINE}/seen/${id}`)).json();

type Video = { large: boolean; playing: boolean; time: number; muted: boolean; format: string };

const videos = (page: Page): Promise<Video[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll("video")].map((v) => ({
      large: Boolean(v.closest("[role=dialog]")),
      playing: !v.paused && !v.ended,
      time: v.currentTime,
      muted: v.muted,
      format: /\.(mp4|webm)/.exec(v.currentSrc)?.[1] ?? "",
    }))
  );

/** The small player is moving, past this second. */
const playsPast = (page: Page, second: number) =>
  expect
    .poll(async () => {
      const [v] = await videos(page);
      return Boolean(v?.playing && v.time > second);
    })
    .toBe(true);

const press = (page: Page) => card(page).getByRole("button", { name: "Play" }).first().click();

test("an upload becomes three cuts, and they play one at a time", async ({ page }, info) => {
  const needsOpen = info.project.name === "firefox-no-decoders";
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  const id = await make(page, "ad.mp4");
  // Only a browser that needs the other format may cost us making it.
  if (needsOpen) expect((await seen(id)).openCopy).toBe(true);
  if (/chrome|edge|android/.test(info.project.name)) expect((await seen(id)).openCopy).toBe(false);

  await press(page);
  await playsPast(page, 1);
  const [small] = await videos(page);
  expect(small.muted).toBe(false);
  if (needsOpen) expect(small.format).toBe("webm");

  // The word across the middle is in the file. Drawn as well, it would double.
  await expect(card(page).locator("svg text")).toHaveCount(0);

  // Enlarging hands over: same second, and never two sounds at once.
  await card(page).hover();
  await card(page).getByRole("button", { name: "Enlarge" }).click();
  let most = 0;
  await expect
    .poll(async () => {
      const all = await videos(page);
      most = Math.max(most, all.filter((v) => v.playing).length);
      const big = all.find((v) => v.large);
      return Boolean(big?.playing && big.time > all[0].time + 0.5);
    })
    .toBe(true);
  expect(most).toBe(1);

  // Closing is silent at once, and leaves the small one at the same place.
  const left = (await videos(page)).find((v) => v.large)?.time ?? 0;
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await videos(page)).some((v) => v.playing)).toBe(false);
  await expect(large(page)).toHaveCount(0);
  expect((await videos(page))[0].time).toBeGreaterThan(left - 0.5);

  expect(errors).toEqual([]);
});

test("a cut plays from its own page, even pressed before it is ready", async ({ page }) => {
  const id = await make(page, "ad.mp4");
  await page.goto(`/dashboard/library/${id}`);
  await press(page);
  await playsPast(page, 0.5);
});

test("a connection that drops is picked up again without a refresh", async ({ page }) => {
  await make(page, "blip.mp4");
  await press(page);
  await playsPast(page, 0.3);
});

test("an MP4 that never loads gives way to the open copy", async ({ page }) => {
  await make(page, "no-mp4.mp4");
  // It may already be on its way there by itself.
  await press(page).catch(() => {});
  await playsPast(page, 0.3);
  expect((await videos(page))[0].format).toBe("webm");
});

test("a video that cannot load says so, and the button brings it back", async ({ page }) => {
  const id = await make(page, "dead.mp4");
  const again = page.getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible({ timeout: 20_000 });
  await fetch(`${PIPELINE}/fix/${id}`);
  await again.click();
  await playsPast(page, 0.3);
});

test("an ad with two cuts in it shows two, and says why", async ({ page }) => {
  const id = await make(page, "two.mp4");
  const cuts = page.getByRole("button", { name: /^Show / });
  await expect(page.getByRole("heading", { name: "Your 2 new micro-ads are ready" })).toBeVisible();
  await expect(cuts).toHaveCount(2);
  await expect(page.getByText("A third would have repeated")).toBeVisible();
  await page.goto("/dashboard/library");
  await expect(page.getByText("1 upload, 2 cuts ready to download.")).toBeVisible();
  await page.goto(`/dashboard/library/${id}`);
  await expect(cuts).toHaveCount(2);
});

test("a video too short to cut is refused and costs nothing", async ({ page }) => {
  await choose(page, "short.mp4", "short.mp4");
  const refused = page.getByText(/^(This|That) video is .+ The minimum is 15 seconds\.$/);
  await expect(refused.or(multiply(page)).first()).toBeVisible();
  // A browser that cannot open the file cannot measure it, so it is sent. The
  // pipeline measures it, says the same, and the token comes back.
  if (await multiply(page).isVisible()) await multiply(page).click();
  await expect(refused.first()).toBeVisible();
  await expect(multiply(page)).toHaveCount(0);
  await expect(page.locator("#upload-box").getByText("3 tokens left")).toBeVisible();
});

for (const [name, type] of [
  ["old-camera.avi", "video/x-msvideo"],
  ["iphone.mov", "video/quicktime"],
]) {
  test(`${name} is taken, whether or not this browser can show it`, async ({ page }) => {
    await choose(page, name, name, type);
    await expect(multiply(page)).toBeVisible();
    await multiply(page).click();
    await expect(page.getByRole("button", { name: "Enlarge" }).first()).toBeAttached();
  });
}

test("a file that is not a video is refused", async ({ page }) => {
  await choose(page, "notes.txt", "poster.jpg", "text/plain");
  await expect(page.getByText("That format isn't supported")).toBeVisible();
  await expect(multiply(page)).toHaveCount(0);
});
