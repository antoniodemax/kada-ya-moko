// The online copy (coworker/server/hosted.py) asks for a password before the app renders.
import { expect, type Page } from "@playwright/test";
import { test } from "./fixtures";

// The gate only runs on https pages, so serve the dev server under an https name.
async function openHosted(page: Page, answer: (secret: string) => number, auth: object = { kind: "password" }) {
  await page.route("https://syntra.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/v1/capabilities") {
      return route.fulfill({ json: { mode: "desktop", auth } });
    }
    if (url.pathname === "/v1/auth/login") {
      const status = answer(String(Object.values(route.request().postDataJSON())[0]));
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
  await expect(page.getByTestId("account-row")).toContainText("Signed in");
  await expect(page.getByTestId("hosted-login")).toHaveCount(0);
});

test("says so when there were too many tries", async ({ page }) => {
  await openHosted(page, () => 429);
  await page.getByLabel("Password").fill("anything");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("Too many tries");
});

// A stand-in for Clerk's scripts: its form is one button that signs `user_me` in.
const FAKE_CLERK = `{
  const listeners = new Set();
  const set = (on) => {
    sessionStorage.setItem("fake-clerk", on ? "1" : "");
    window.Clerk.user = on ? { id: "user_me", primaryEmailAddress: { emailAddress: "ada@example.com" } } : null;
    window.Clerk.session = on ? { getToken: async () => "clerk-jwt" } : null;
    listeners.forEach((l) => l());
  };
  window.Clerk = {
    load: async () => set(sessionStorage.getItem("fake-clerk") === "1"),
    addListener: (l) => (listeners.add(l), () => listeners.delete(l)),
    mountSignIn: (node) => {
      const b = document.createElement("button");
      b.textContent = "Continue with Google";
      b.onclick = () => set(true);
      node.replaceChildren(b);
    },
    unmountSignIn: (node) => node.replaceChildren(),
    signOut: async () => set(false),
  };
}`;

async function openWithClerk(page: Page, status: number) {
  await page.route("https://clerk.test/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: route.request().url().includes("clerk-js") ? FAKE_CLERK : "",
    }),
  );
  const key = "pk_test_" + Buffer.from("clerk.test$").toString("base64");
  const answer = (secret: string) => (secret === "clerk-jwt" ? status : 401);
  await openHosted(page, answer, { kind: "clerk", publishable_key: key });
}

test("an owner signs in with Clerk and the app opens", async ({ page }) => {
  await openWithClerk(page, 200);
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect(page.getByTestId("hosted-login")).toHaveCount(0);

  // The account row names the person who signed in, and signs them out.
  await expect(page.getByTestId("account-row")).toContainText("Ada");
  await page.getByTestId("account-row").click();
  await expect(page.getByTestId("account-menu")).toContainText("ada@example.com");
  await expect(page.getByTestId("account-sign-in")).toHaveCount(0);
  await page.getByTestId("account-menu").getByText("Sign out").click();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
});

test("someone else is turned away, sees their ID, and can switch account", async ({ page }) => {
  await openWithClerk(page, 403);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page.getByRole("alert")).toContainText("This account can't open SYNTRA");
  await expect(page.getByText("user_me")).toBeVisible();
  await page.getByRole("button", { name: "Use another account" }).click();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
});
