// The online copy (coworker/server/hosted.py) asks for a password before the app renders.
import { expect, type Page } from "@playwright/test";
import { test } from "./fixtures";

// The gate only runs on https pages, so serve the dev server under an https name.
async function openHosted(page: Page, answer: (password: string) => number) {
  await page.route("https://syntra.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/v1/capabilities") {
      return route.fulfill({ json: { mode: "desktop", auth: { kind: "password" } } });
    }
    if (url.pathname === "/v1/auth/login") {
      const status = answer(route.request().postDataJSON().password);
      return route.fulfill({ status, json: status === 200 ? { token: "good-token" } : {} });
    }
    if (url.pathname.startsWith("/v1/")) return route.fallback();
    const res = await route.fetch({ url: `http://localhost:5199${url.pathname}${url.search}` });
    return route.fulfill({ response: res });
  });
  await page.goto("https://syntra.test/");
}

test("asks for the password, explains a wrong one, then opens the app", async ({ page }) => {
  await openHosted(page, (p) => (p === "right password" ? 200 : 401));
  await expect(page.getByRole("heading", { name: "Sign in to SYNTRA" })).toBeVisible();
  await page.getByLabel("Password").fill("nope");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("That password is not right. Try again.");

  await page.getByLabel("Password").fill("right password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("hosted-login")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect(page.getByTestId("hosted-login")).toHaveCount(0);
});

test("says so when there were too many tries", async ({ page }) => {
  await openHosted(page, () => 429);
  await page.getByLabel("Password").fill("anything");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("Too many tries");
});
