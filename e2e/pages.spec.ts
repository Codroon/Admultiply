import { expect, test } from "@playwright/test";

/* The public pages: they open, nothing breaks, nothing hangs off the side of
   the screen, and every picture arrives. */

for (const path of ["/", "/pricing", "/login", "/terms", "/privacy", "/refund-policy"]) {
  test(`${path} opens cleanly`, async ({ page, baseURL }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.url().startsWith(baseURL as string) && r.status() >= 400) {
        errors.push(`${r.status()} ${r.url()}`);
      }
    });

    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();

    // Down and back, so whatever waits to be scrolled to has its chance.
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 700) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    });

    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(over).toBeLessThanOrEqual(0);

    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.images]
            // Hidden ones are given a stand in a pixel wide, on purpose.
            .filter((i) => i.offsetWidth > 1 && i.currentSrc && i.complete && !i.naturalWidth)
            .map((i) => i.currentSrc)
        )
      )
      .toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("the footer says who built the site", async ({ page }) => {
  await page.goto("/pricing");
  const maker = page.locator("footer").getByRole("link", { name: "Codroon" });
  await maker.scrollIntoViewIfNeeded();
  await expect(maker).toBeVisible();
  await expect(maker).toHaveAttribute("href", "https://codroon.com");
  await expect(maker).toHaveAttribute("target", "_blank");
});

/* Only on Cloudflare, where each of these has gone wrong once: every visit
   made the page again, and browsers were told to keep it for a month. */
test("pages are ready made, and browsers ask for them again", async ({ request }) => {
  test.skip(process.env.E2E_HOST !== "cloudflare", "Vercel does this by itself");
  for (const path of ["/", "/pricing", "/login"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["x-opennext-cache"], path).toBe("HIT");
    expect(headers["cache-control"], path).toBe("private, max-age=0, must-revalidate");
  }
});
