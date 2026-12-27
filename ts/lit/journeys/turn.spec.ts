import { expect, test, type Page } from "@playwright/test";

const turning = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.classList.contains("hy-turning"));

/** Counts the transitions the page starts, and the names on it in the old and the new picture. */
const watch = (): void => {
  const w = window as unknown as { turns: string[][]; faults: string[] };
  w.turns = [];
  w.faults = [];
  window.addEventListener("unhandledrejection", e => w.faults.push(String(e.reason)));
  const start = document.startViewTransition.bind(document);
  const named = () => [...document.querySelectorAll<HTMLElement>("*")].map(e => e.style.getPropertyValue("view-transition-name")).filter(Boolean);
  document.startViewTransition = ((update: () => Promise<void>) => {
    const turn = named();
    w.turns.push(turn);
    return start(async () => {
      await update();
      turn.push("|", ...named());
    });
  }) as typeof document.startViewTransition;
};

test("a page change animates, keeps the scroll position and takes input again", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 420 });
  await page.addInitScript(watch);
  await page.goto("/");
  const row = page.locator('main [data-hy-id^="T-"]').last();
  await row.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await page.waitForTimeout(200);
  const at = await page.evaluate(() => scrollY);
  const list = await page.locator("main .hy-title").first().textContent();
  await row.locator(".hy-label").first().click();
  await expect(page.locator("main .hy-title").first()).not.toHaveText(list!);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("hy-turning"))).toBe(false);

  await page.goBack();
  await expect(page.locator("main .hy-title").first()).toHaveText(list!);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(at);
  await expect.poll(() => turning(page)).toBe(false);
  // A press during the motion ends it. The motion is made long, so it still runs.
  await page.evaluate(() => {
    document.documentElement.style.setProperty("--hy-turn", "30s");
    document.documentElement.style.setProperty("--hy-turn-move", "30s");
  });
  await row.locator(".hy-label").first().click();
  await expect(page.locator("main .hy-title").first()).not.toHaveText(list!);
  expect(await turning(page)).toBe(true);
  await page.mouse.click(5, 415);
  await expect.poll(() => turning(page)).toBe(false);

  const turns = await page.evaluate(() => (window as unknown as { turns: string[][] }).turns);
  expect(turns).toHaveLength(3);
  expect(await page.evaluate(() => (window as unknown as { faults: string[] }).faults)).toEqual([]);
});

test("a reload keeps the scroll position of the page and of the one below it", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 420 });
  await page.goto("/");
  const row = page.locator('main [data-hy-id^="T-"]').last();
  await row.scrollIntoViewIfNeeded();
  const at = await page.evaluate(() => scrollY);
  expect(at).toBeGreaterThan(0);
  // The position is saved once scrolling stops.
  const saved = () => page.evaluate(() => ((history.state as { scrolls?: [string, number][] }).scrolls ?? []).length);
  await expect.poll(saved).toBe(1);
  await page.reload();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(at);
  await row.locator(".hy-label").first().click();
  await expect(page.locator(".hy-back")).toBeVisible();
  await expect.poll(saved).toBe(2);
  await page.reload();
  await expect(page.locator(".hy-back")).toBeVisible();
  await page.goBack();
  await expect(row).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(at);
});

test("a change between two pages with 6000 paired items stays quick", async ({ page }) => {
  await page.route("**/halyard/**", async route => {
    const url = new URL(route.request().url());
    const path = url.searchParams.get("path");
    // The server has other content under these paths, so its live updates must not reach the page.
    if (url.pathname.endsWith("/stream")) return route.fulfill({ status: 204 });
    if (!url.pathname.endsWith("/page") || !path) return route.continue();
    const blocks = Array.from({ length: 6000 }, (_, i) => ({ id: `b${i}`, type: "halyard.entry@1", label: `Row ${i}`, match: `k${i}` }));
    const actions = [{ id: "go", kind: "open", label: "Go", scope: { level: "page" }, to: "/other" }];
    return route.fulfill({ json: { halyard: "2.1", path, title: path === "/other" ? "Other" : "First", position: "1", blocks, actions } });
  });
  await page.addInitScript(() => {
    new PerformanceObserver(l => l.getEntries().forEach(e => performance.mark(`long-${Math.round(e.duration)}`))).observe({ type: "longtask" });
  });
  await page.goto("/");
  await expect(page.locator("main .hy-title").first()).toHaveText("First");
  const tasks = () => page.evaluate(() => performance.getEntriesByType("mark").map(m => Number(m.name.slice(5))).filter(Number.isFinite));
  const before = Math.max(...await tasks());
  await page.evaluate(() => performance.clearMarks());
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(page.locator("main .hy-title").first()).toHaveText("Other");
  await page.waitForTimeout(300);
  const after = Math.max(0, ...await tasks());
  // The time to draw the first page stands for the speed of the machine. A lookup per pair took about 25 times as long.
  expect(after).toBeLessThan(before * 10);
});

test("reduced motion changes the page at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(watch);
  await page.goto("/");
  await page.locator('main [data-hy-id^="T-"] .hy-label').first().click();
  await expect(page.locator(".hy-back")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { turns: string[][] }).turns)).toEqual([]);
});
