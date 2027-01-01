// Finish Line: one project at a time; the robot refuses a second one.
import { expect } from "@playwright/test";
import { test } from "./fixtures";

const projects = Array.from({ length: 50 }, (_, i) => ({
  repo: `me/project-${i}`,
  name: `project-${i}`,
  about: "",
  started: "2026-01-01T00:00:00Z",
  touched: "2026-02-01T00:00:00Z",
}));
const days = Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${15 + i}`, commits: i % 3 === 0 ? 2 : 0 }));
const base = { sample: false, active: null, finished: [], dropped: [], days, paused: null, pauses: [], weakness: null, past_weaknesses: [] };
const box = (title: string, sha = "") => ({
  title,
  at: sha ? "2026-12-28T10:00:00Z" : null,
  commit: sha ? { sha, title: `Commit for ${title}` } : null,
});
const quiet = { done: false, commits: 0, message: "", ticked: [] };
const active = {
  repo: "me/project-0",
  name: "project-0",
  done: "People can buy",
  progress: 33,
  slipped: false,
  boxes: [box("Products show", "abc1234def"), box("Cart has a total"), box("Orders arrive")],
  steps_done: [],
  step: { title: "Add a total", detail: "In cart.js", minutes: 20, small: false },
};
const weakness = {
  weakness: "You polish.",
  strength: "You start.",
  improve: "One feature first.",
  rule: "no_polish",
  at: "2026-12-24T10:00:00Z",
  kept: [true, false, null, true, null, null, null],
  numbers: {
    projects: 50, started_this_year: 18, stopped_in_a_week: 11, finished: 0,
    missed_steps: 2, smaller_steps: 1, recent_commits: 30, polish_commits: 9,
  },
};

test("pick one, get one step, and a second project is refused", async ({ page }) => {
  await page.route("**/v1/finish-line", (route) => route.fulfill({ json: { ...base, projects } }));
  await page.route("**/v1/finish-line/choose", (route) => {
    expect(route.request().postDataJSON()).toEqual({ repo: "me/project-0", done: "People can buy", lang: "en" });
    return route.fulfill({ json: { ...base, active } });
  });
  await page.route("**/v1/finish-line/check", (route) =>
    route.fulfill({ json: { ...base, active, result: quiet } }),
  );
  await page.goto("/");
  await page.getByTestId("nav-finish-line").click();

  await expect(page.locator(".fl-project")).toHaveCount(12);
  await page.getByRole("button", { name: "Show all 50" }).click();
  await expect(page.locator(".fl-project")).toHaveCount(50);

  await page.locator(".fl-project input").first().check();
  await page.getByLabel("What does done mean?").fill("People can buy");
  await page.getByRole("button", { name: "Finish this one" }).click();
  await expect(page.getByRole("heading", { name: "Add a total" })).toBeVisible();

  await page.getByRole("button", { name: "Check my work" }).click();
  await expect(page.getByTestId("finish-robot")).toHaveAttribute("data-mood", "worried");

  await page.getByRole("button", { name: "Start something new" }).click();
  await expect(page.getByText("No. You already have project-0 open.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Drop project-0" })).toBeDisabled();
});

test("a server error is shown in plain words", async ({ page }) => {
  await page.route("**/v1/finish-line", (route) => route.fulfill({ json: { ...base, projects } }));
  await page.route("**/v1/finish-line/choose", (route) =>
    route.fulfill({ status: 409, json: { error: "Add an AI key in Settings, under Models & Keys, first." } }),
  );
  await page.goto("/");
  await page.getByTestId("nav-finish-line").click();
  await page.locator(".fl-project input").first().check();
  await page.getByLabel("What does done mean?").fill("People can buy");
  await page.getByRole("button", { name: "Finish this one" }).click();
  await expect(page.getByRole("alert")).toHaveText("Add an AI key in Settings, under Models & Keys, first.");
});

test("the robot answers, speaks, can be muted, and switches to Kiswahili", async ({ page }) => {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    (window as any).spoken = spoken;
    Object.defineProperty(window, "speechSynthesis", {
      value: { getVoices: () => [], cancel: () => {}, speak: (u: SpeechSynthesisUtterance) => spoken.push(u.text) },
    });
  });
  const spoken = () => page.evaluate(() => (window as any).spoken as string[]);
  await page.route("**/v1/finish-line", (route) => route.fulfill({ json: { ...base, active, projects } }));
  await page.route("**/v1/finish-line/talk", (route) =>
    route.fulfill({ json: { reply: `Heard: ${route.request().postDataJSON().text}`, mood: "stop" } }),
  );
  await page.route("**/v1/finish-line/check", (route) => route.fulfill({ json: { ...base, active, result: quiet } }));
  await page.route("**/v1/finish-line/mirror", (route) =>
    route.fulfill({ json: { ...base, active, weakness } }),
  );
  const voiced: string[] = [];
  await page.route("**/v1/finish-line/voice", (route) => {
    voiced.push(route.request().postDataJSON().text);
    return route.fulfill({ status: 404, json: { error: "none" } });
  });
  await page.goto("/");
  await page.getByTestId("nav-finish-line").click();
  await expect.poll(spoken).toContain("One small step on project-0 today. That is all.");

  await page.getByLabel("Talk to the robot").fill("New idea!");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Heard: New idea!")).toBeVisible();
  await expect(page.getByTestId("finish-robot")).toHaveAttribute("data-mood", "stop");
  await expect.poll(spoken).toContain("Heard: New idea!");

  await page.getByRole("button", { name: "Mute robot" }).click();
  const before = (await spoken()).length;
  await page.getByRole("button", { name: "What is my weakness?" }).click();
  await expect(page.getByTestId("finish-mirror")).toContainText("11 of 50 projects stopped within a week");
  await expect(page.getByTestId("finish-mirror")).toContainText("Kept on 2 of 3 days");
  expect((await spoken()).length).toBe(before);

  await page.getByRole("button", { name: "Unmute robot" }).click();
  await page.getByRole("radio", { name: "Kiswahili" }).click();
  await page.getByRole("button", { name: "Start something new" }).click();
  await expect(page.getByText("Hapana. Tayari una project-0 ambao haujaisha.")).toBeVisible();
  await expect.poll(() => voiced).toContain("Hapana. Tayari una project-0 ambao haujaisha.");
});

test("the page ticks a box by itself and shows the commit that proved it", async ({ page }) => {
  await page.clock.install();
  let looks = 0;
  await page.route("**/v1/finish-line", (route) => route.fulfill({ json: { ...base, active, projects, weakness } }));
  await page.route("**/v1/finish-line/check", (route) => {
    expect(route.request().postDataJSON()).toEqual({ lang: "en", auto: true });
    if (++looks === 1) return route.fulfill({ json: { ...base, active, weakness, result: quiet } });
    const boxes = [active.boxes[0], box("Cart has a total", "fed9876cba"), active.boxes[2]];
    const result = { done: false, commits: 1, message: "", ticked: ["Cart has a total"] };
    return route.fulfill({ json: { ...base, active: { ...active, boxes, progress: 67 }, weakness, result } });
  });
  await page.goto("/");
  await page.getByTestId("nav-finish-line").click();
  await expect(page.getByText("1 of 3 done")).toBeVisible();
  await expect.poll(() => looks).toBe(1);
  await expect(page.getByText("You worked on project-0 on 5 of the last 14 days")).toBeVisible();

  await page.clock.fastForward("03:01");
  await expect(page.getByText("I saw your work. Ticked: Cart has a total.")).toBeVisible();
  await expect(page.getByText("2 of 3 done")).toBeVisible();
  await expect(page.getByRole("link", { name: "Commit for Cart has a total" })).toHaveAttribute(
    "href",
    "https://github.com/me/project-0/commit/fed9876cba",
  );
  await expect(page.getByTestId("finish-robot")).toHaveAttribute("data-mood", "happy");
  expect(looks).toBe(2);
});

test("a project without a checklist says one is being made", async ({ page }) => {
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/v1/finish-line", (route) =>
    route.fulfill({ json: { ...base, active: { ...active, boxes: undefined, progress: 0 }, projects } }),
  );
  await page.route("**/v1/finish-line/check", async (route) => {
    await waiting;
    return route.fulfill({ json: { ...base, active, result: quiet } });
  });
  await page.goto("/");
  await page.getByTestId("nav-finish-line").click();
  await expect(page.getByText("Making your checklist from the code.")).toBeVisible();
  answer();
  await expect(page.getByTestId("finish-boxes")).toContainText("Orders arrive");
});

test("completed projects have their own tab, and one finished earlier can be added", async ({ page }) => {
  const portfolio = { repo: "me/portfolio", name: "portfolio", at: "2026-12-28T10:00:00Z", steps: 0, done: "Visitors can reach me", boxes: [box("Contact form works", "abc1234def")] };
  await page.route("**/v1/finish-line", (route) => route.fulfill({ json: { ...base, active, projects } }));
  await page.route("**/v1/finish-line/check", (route) => route.fulfill({ json: { ...base, active, result: quiet } }));
  let tries = 0;
  await page.route("**/v1/finish-line/prove", (route) => {
    expect(route.request().postDataJSON()).toEqual({ repo: "me/project-1", done: "Visitors can reach me", lang: "en" });
    if (++tries === 1) return route.fulfill({ status: 409, json: { error: "Not added. SYNTRA found proof for 1 of 2." } });
    return route.fulfill({ json: { ...base, active, projects, finished: [portfolio] } });
  });
  await page.goto("/");
  await page.getByTestId("nav-finish-line").click();
  await page.getByRole("tab", { name: "Completed (0)" }).click();
  await expect(page.getByText("Projects appear here when you finish them.")).toBeVisible();
  await expect(page.locator("#fl-prove-repo option", { hasText: /^project-0$/ })).toHaveCount(0); // the open one

  await page.getByLabel("Which project?").selectOption("me/project-1");
  await page.getByLabel("What does done mean?").fill("Visitors can reach me");
  await page.getByRole("button", { name: "Check and add" }).click();
  await expect(page.getByRole("alert")).toHaveText("Not added. SYNTRA found proof for 1 of 2.");
  await page.getByRole("button", { name: "Check and add" }).click();

  await expect(page.getByRole("tab", { name: "Completed (1)" })).toBeVisible();
  await expect(page.getByText("I checked portfolio. Everything has proof. It is finished.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Commit for Contact form works" })).toHaveAttribute(
    "href",
    "https://github.com/me/portfolio/commit/abc1234def",
  );
  await page.getByRole("tab", { name: "Working on" }).click();
  await expect(page.getByRole("heading", { name: "Add a total" })).toBeVisible();
});

test("something urgent pauses the project, and coming back resumes it", async ({ page }) => {
  const pause = { reason: "Client payments are down", at: "2026-12-28T10:00:00Z", until: null };
  let looks = 0;
  await page.route("**/v1/finish-line", (route) => route.fulfill({ json: { ...base, active, projects } }));
  await page.route("**/v1/finish-line/check", (route) => {
    looks++;
    return route.fulfill({ json: { ...base, active, result: { ...quiet, others: 2 } } });
  });
  await page.route("**/v1/finish-line/pause", (route) => {
    expect(route.request().postDataJSON()).toEqual({ reason: pause.reason });
    return route.fulfill({ json: { ...base, active, paused: pause, pauses: [pause] } });
  });
  await page.route("**/v1/finish-line/resume", (route) =>
    route.fulfill({ json: { ...base, active, pauses: [{ ...pause, until: "2026-12-28T12:00:00Z" }] } }),
  );
  await page.goto("/");
  await page.getByTestId("nav-finish-line").click();
  await page.getByRole("button", { name: "Check my work" }).click();
  await expect(page.getByText("it is not under your GitHub name")).toBeVisible();

  await page.getByRole("button", { name: "Something urgent came up" }).click();
  await expect(page.getByRole("button", { name: "Pause project-0" })).toBeDisabled();
  await page.getByLabel("What came up?").fill(pause.reason);
  await page.getByRole("button", { name: "Pause project-0" }).click();
  await expect(page.getByTestId("finish-paused")).toContainText(pause.reason);
  await expect(page.getByRole("button", { name: "Check my work" })).toHaveCount(0);
  const before = looks;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

  await page.getByRole("button", { name: "I'm back" }).click();
  await expect(page.getByText("Welcome back. Your step is where you left it.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Add a total" })).toBeVisible();
  await expect(page.getByText("Client payments are down")).toBeVisible();
  expect(looks).toBe(before);
});

test("the robot plays Grok's voice, and says so when Grok refuses", async ({ page }) => {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    const played: string[] = [];
    Object.assign(window, { spoken, played });
    Object.defineProperty(window, "speechSynthesis", {
      value: { getVoices: () => [], cancel: () => {}, speak: (u: SpeechSynthesisUtterance) => spoken.push(u.text) },
    });
    HTMLMediaElement.prototype.play = async function () {
      played.push(this.src);
    };
  });
  const count = (name: string) => page.evaluate((n) => (window as any)[n].length as number, name);
  await page.route("**/v1/finish-line", (route) => route.fulfill({ json: { ...base, active, projects } }));
  await page.route("**/v1/finish-line/check", (route) => route.fulfill({ json: { ...base, active, result: quiet } }));
  let works = true;
  await page.route("**/v1/finish-line/voice", (route) => {
    if (route.request().postDataJSON().basic) return route.fulfill({ status: 404, json: { error: "none" } });
    return works
      ? route.fulfill({ body: "mp3", contentType: "audio/mpeg" })
      : route.fulfill({ status: 502, json: { error: "Grok did not accept your key for voice." } });
  });
  await page.goto("/");
  await page.getByTestId("nav-finish-line").click();
  await expect.poll(() => count("played")).toBeGreaterThan(0);
  expect(await count("spoken")).toBe(0);

  works = false;
  await page.getByRole("button", { name: "Start something new" }).click();
  await expect(page.getByText("Grok did not accept your key for voice.")).toBeVisible();
  await expect.poll(() => count("spoken")).toBeGreaterThan(0);
});
