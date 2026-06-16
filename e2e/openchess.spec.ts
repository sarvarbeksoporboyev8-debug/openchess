import { test, expect, Page } from "@playwright/test";

const ROUTES = ["/", "/puzzles", "/learn", "/theory", "/watch", "/community", "/analysis", "/game", "/variants", "/correspondence", "/studies", "/tournaments", "/settings"];

// fail a test if the page logs a console error or throws
function trackErrors(page: Page): string[] {
  const errs: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  page.on("pageerror", (e) => errs.push("PAGEERROR: " + e.message));
  return errs;
}

test("home renders with nav + boards", async ({ page }) => {
  const errs = trackErrors(page);
  await page.goto("/");
  await expect(page.locator("h1").first()).toHaveText(/Quick pairing/);
  await expect(page.locator("header nav a")).toHaveCount(7);
  expect(await page.locator('div[style*="aspect-ratio"]').count()).toBeGreaterThan(0);
  expect(errs, errs.join("\n")).toHaveLength(0);
});

test("every route renders without errors", async ({ page }) => {
  for (const r of ROUTES) {
    const errs = trackErrors(page);
    await page.goto(r);
    await expect(page.locator("main")).toBeVisible();
    await page.waitForTimeout(600);
    expect(errs, `${r}:\n${errs.join("\n")}`).toHaveLength(0);
  }
});

test("play vs computer — a move registers and the bot replies", async ({ page }) => {
  await page.goto("/game");
  await expect(page.locator('[data-sq="52"]')).toBeVisible(); // e2
  await page.locator('[data-sq="52"]').click(); // select e2 pawn
  await page.locator('[data-sq="36"]').click(); // move to e4
  // our move appears in the move list, then the bot answers
  await expect(page.locator(".ocmv").first()).toBeVisible();
  await expect.poll(async () => page.locator(".ocmv").count(), { timeout: 15000 }).toBeGreaterThanOrEqual(2);
});

test("vs computer is powered by Stockfish", async ({ page }) => {
  const sfLoaded = page.waitForRequest(/\/engine\/stockfish\.wasm/, { timeout: 25000 });
  await page.goto("/game");
  await page.locator('[data-sq="52"]').click();
  await page.locator('[data-sq="36"]').click();
  await sfLoaded; // the bot's move spun up the Stockfish worker → fetched its wasm
  await expect.poll(async () => page.locator(".ocmv").count(), { timeout: 25000 }).toBeGreaterThanOrEqual(2);
});

test("analysis is powered by Stockfish", async ({ page }) => {
  const sf = page.waitForRequest(/\/engine\/stockfish\.wasm/, { timeout: 25000 });
  await page.goto("/analysis");
  await expect(page.getByText(/OpenChess Cloud/)).toBeVisible();
  await sf; // analysis loads Stockfish (the old depth-2 evaluator never would)
});

test("import & analyze a chess.com game from its link", async ({ page }) => {
  await page.goto("/analysis?import=" + encodeURIComponent("https://www.chess.com/game/live/170003695660"));
  await expect(page.getByText(/SarvarbekSoporboev2003 vs MasBlorokMadu/)).toBeVisible({ timeout: 20000 });
  await expect.poll(async () => page.locator(".ocmv").count(), { timeout: 20000 }).toBeGreaterThan(20); // full game loaded into the board
});

test("puzzles loads a board", async ({ page }) => {
  await page.goto("/puzzles");
  await expect(page.locator('div[style*="aspect-ratio"]').first()).toBeVisible();
});

test("register signs in and shows the username", async ({ page }) => {
  const u = "e2e" + Date.now().toString().slice(-7);
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  // switch to register
  await page.getByRole("button", { name: /Create one/ }).click();
  await page.getByPlaceholder("Username").fill(u);
  await page.getByPlaceholder("Email").fill(u + "@e2e.test");
  await page.getByPlaceholder("Password").fill("hunter2x");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText(u, { exact: false })).toBeVisible({ timeout: 12000 });
});

test("community forum tab loads", async ({ page }) => {
  await page.goto("/community");
  await page.getByRole("button", { name: "Forum" }).click();
  await expect(page.getByText(/Recent threads|Categories/).first()).toBeVisible();
});
