// The logo is the way home, and the start-screen robot greets when clicked.
import { expect } from "@playwright/test";
import { test } from "./fixtures";

test("the logo opens a fresh start screen from another page", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("nav-automations").click();
  await expect(page.getByTestId("robot")).toHaveCount(0);
  await page.getByTestId("brand-home").click();
  await expect(page.getByTestId("robot")).toBeVisible();
  // The empty draft carries no "New session" title above the robot.
  await expect(page.getByTestId("session-title")).toHaveCount(0);
});

test("the speech bubble stays on screen on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await page.locator(".main-topbar-actions button").last().click({ force: true }).catch(() => {});
  // Measure once fully typed, after the pop-in scale has settled.
  await expect(page.locator(".robot-untyped")).toHaveText("", { timeout: 6000 });
  const box = (await page.locator(".robot-says").boundingBox({ timeout: 12000 }))!;
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(box.y).toBeGreaterThanOrEqual(48); // clear of the top bar, which clips it
});

const HELLO = "Hi, I'm SYNTRA.Online and ready to work.";
const squash = (s: string | null) => (s ?? "").replace(/\n/g, "");

test("the robot types its hello, clears it, and repeats it every 8 seconds", async ({ page }) => {
  await page.goto("/");
  const says = page.locator(".robot-says");
  await expect(says).toBeVisible();
  const first = Date.now();
  // Typed at a readable pace: not all there at once, all there before it clears.
  await expect(says.locator(".robot-untyped")).not.toHaveText("");
  await expect(says.locator(".robot-untyped")).toHaveText("", { timeout: 4500 });
  expect(squash(await says.textContent())).toBe(HELLO);
  await expect(says).toHaveCount(0, { timeout: 5000 });
  await expect(says).toBeVisible({ timeout: 6000 });
  expect(Date.now() - first).toBeGreaterThan(7000);
  expect(Date.now() - first).toBeLessThan(10000);
  expect(squash(await says.textContent())).toBe(HELLO);
});

test("clicking the robot gets an answer, announced to screen readers", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Say hi to SYNTRA" }).click();
  await expect(page.locator(".robot-says")).toContainText("All systems ready.");
  await expect(page.getByTestId("robot").getByRole("status")).toContainText("All systems ready.");
});

test("with reduced motion the robot still speaks but nothing moves", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".robot-says")).toContainText("Hi, I'm SYNTRA.");
  await expect(page.locator(".robot-hand")).toHaveCSS("animation-name", "none");
  await expect(page.locator(".robot-eyes")).toHaveCSS("animation-name", "none");
});
