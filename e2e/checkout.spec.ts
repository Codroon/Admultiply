import { expect, test, type Page } from "@playwright/test";

/* The payment page, with a stand in for Stripe: no key, no account and no
   card here can reach the real one. What is checked is ours: the right plan,
   the form put on the page and taken off again, and a way to pay when the
   form cannot be shown. */

test.skip(process.env.E2E_HOST === "cloudflare", "the stand in key is not known there");

/* Does what Stripe's script does as far as our page can tell: an empty frame
   of a set height, which takes another height once the form is drawn. */
const STAND_IN = `window.Stripe = (key) => ({
  createEmbeddedCheckoutPage: async ({ fetchClientSecret }) => {
    const secret = await fetchClientSecret();
    const form = document.createElement("div");
    form.style.height = "620px";
    return {
      mount: (place) => {
        place.append(form);
        setTimeout(() => {
          form.textContent = key + " " + secret;
          form.style.height = "900px";
        }, 300);
      },
      destroy: () => form.remove(),
    };
  },
});`;

async function pretend(page: Page, script: string | null) {
  const asked: string[] = [];
  await page.route("https://js.stripe.com/**", (route) =>
    script === null
      ? route.abort()
      : route.fulfill({ contentType: "text/javascript", body: script })
  );
  await page.route("**/api/billing/checkout", async (route) => {
    asked.push(JSON.parse(route.request().postData() ?? "{}").plan);
    await route.fulfill({ json: { ok: true, clientSecret: `form-${asked.length}` } });
  });
  return asked;
}

test("the form for the plan that was chosen", async ({ page }) => {
  const asked = await pretend(page, STAND_IN);
  await page.goto("/dashboard/checkout/creator");
  await expect(page.getByRole("heading", { name: "Get Creator" })).toBeVisible();
  await expect(page.locator("main")).toContainText("$39");
  await expect(page.locator("main")).toContainText("25 / month");

  await expect(page.locator("[data-payment-form=ready]")).toHaveText(/^pk_test_\S+ form-\d$/);
  await expect(page.getByText("Loading the payment form")).toHaveCount(0);
  expect(new Set(asked)).toEqual(new Set(["creator"]));

  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(over).toBeLessThanOrEqual(0);
});

test("a way to pay when Stripe's script is kept out", async ({ page }) => {
  await pretend(page, null);
  await page.goto("/dashboard/checkout/starter");
  await expect(page.locator("main").getByRole("alert")).toHaveText("The payment form did not load.");
  await expect(page.getByRole("button", { name: "Pay on Stripe's page" })).toBeVisible();
});

test("the pricing page leads to paying for that plan", async ({ page }) => {
  await page.goto("/pricing");
  await expect(page.getByRole("link", { name: "Get Creator" }).first()).toHaveAttribute(
    "href",
    "/signup?next=/dashboard/checkout/creator"
  );
});

test("a plan that is not for sale has no payment page", async ({ page }) => {
  await page.goto("/dashboard/checkout/free");
  await expect(page.getByRole("heading", { name: /^Get / })).toHaveCount(0);
});
