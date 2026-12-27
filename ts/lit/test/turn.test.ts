import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { html } from "lit";
import type { Page } from "@sourcehaven/halyard";
import "../src/app.js";
import type { HalyardAppElement } from "../src/app.js";
import { Renderers } from "../src/index.js";
import { Turn } from "../src/turn.js";

const KEY = 'x"; } * { color: red } <b>';

function pages(): Record<string, Page> {
  return {
    "/list": {
      halyard: "2.1", path: "/list", title: "List", position: "1",
      blocks: [
        { id: "row", type: "halyard.entry@1", label: "Row", match: KEY },
        { id: "other", type: "halyard.entry@1", label: "Other", match: "thing:2" },
      ],
      actions: [
        { id: "open", kind: "open", label: "Open", scope: { level: "page" }, to: "/item" },
        { id: "swap", kind: "open", label: "Swap", scope: { level: "page" }, to: "/item", intent: "replace" },
        { id: "task", kind: "open", label: "Task", scope: { level: "page" }, to: "/task", intent: "task" },
        { id: "gone", kind: "open", label: "Gone", scope: { level: "page" }, to: "/nowhere" },
      ],
    },
    "/item": { halyard: "2.1", path: "/item", title: "Item", position: "1", blocks: [{ id: "whole", type: "halyard.entry@1", label: "Row", match: KEY }] },
    "/task": { halyard: "2.1", path: "/task", title: "Task", position: "1", blocks: [] },
  };
}

/** Stands in for the browser: it calls back a little later, as the browser does. */
class FakeTransition {
  readonly ready: Promise<void>;
  readonly finished: Promise<void>;
  skipped = false;
  /** The names on the page when its old and its new picture were taken. */
  names: string[][] = [];
  finish!: () => void;

  constructor(update: () => Promise<void>, failReady: boolean) {
    this.names.push(names());
    const done = new Promise((r) => setTimeout(r, 5)).then(update).then(() => void this.names.push(names()));
    this.ready = done.then(() => {
      if (failReady) throw new Error("skipped");
    });
    this.finished = new Promise<void>((r) => (this.finish = r));
  }

  skipTransition(): void {
    this.skipped = true;
    this.finish();
  }
}

function names(): string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-hy-id]")]
    .filter((el) => el.style.getPropertyValue("view-transition-name"))
    .map((el) => `${el.dataset.hyId}=${el.style.getPropertyValue("view-transition-name")}`);
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe("the change from one page to another", () => {
  let app: HalyardAppElement;
  let runs: FakeTransition[];
  let served: Record<string, Page>;
  let failReady: boolean;
  let slow: number;

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) {
      await wait(2);
      await app.updateComplete;
    }
  };
  const press = async (label: string): Promise<void> => {
    [...app.querySelectorAll<HTMLButtonElement>(".hy-header .hy-menu-item")].find((b) => b.textContent?.trim() === label)!.click();
    await settle();
  };
  const back = async (): Promise<void> => {
    app.querySelector<HTMLButtonElement>(".hy-back")!.click();
    await settle();
  };
  const title = (): string => app.querySelector("main .hy-title")!.textContent!.trim();

  beforeEach(async () => {
    runs = [];
    window.scrollTo(0, 0);
    served = pages();
    failReady = false;
    slow = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL): Promise<Response> => {
      const u = new URL(String(input));
      const json = (v: unknown, status = 200): Response => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
      if (u.pathname === "/h/shell") return json({ halyard: "2.1", title: "Test", home: "/list" });
      if (u.pathname === "/h/stream") return new Response(null, { status: 204 });
      if (slow) await wait(slow);
      const p = served[u.searchParams.get("path") ?? ""];
      return p ? json(p) : json({ code: "not_found" }, 404);
    });
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    };
    (document as unknown as Record<string, unknown>).startViewTransition = (update: () => Promise<void>) => {
      const t = new FakeTransition(update, failReady);
      runs.push(t);
      return t;
    };
    // This DOM has no layout, so every element gets one box in view.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.dataset.hyId ? new DOMRect(10, 100, 200, 40) : new DOMRect(0, 0, 0, 0);
    });
    app = document.createElement("halyard-app");
    app.routing = "memory";
    app.renderers = new Renderers();
    app.server = "http://127.0.0.1:1/h";
    document.body.append(app);
    await settle();
  });

  afterEach(() => {
    app.remove();
    delete (document as unknown as Record<string, unknown>).startViewTransition;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not animate the first page", () => {
    expect(title()).toBe("List");
    expect(runs).toHaveLength(0);
  });

  it("moves the item that stands for the same thing, there and back", async () => {
    await press("Open");
    expect(title()).toBe("Item");
    expect(runs).toHaveLength(1);
    expect(runs[0]!.names).toEqual([["row=hy-turn-1"], ["whole=hy-turn-1"]]);
    expect(document.documentElement.classList.contains("hy-turning")).toBe(true);
    runs[0]!.finish();
    await settle();
    expect(names()).toEqual([]);
    expect(document.documentElement.classList.contains("hy-turning")).toBe(false);
    await back();
    expect(title()).toBe("List");
    expect(runs[1]!.names).toEqual([["whole=hy-turn-1"], ["row=hy-turn-1"]]);
  });

  it("moves the marked part of an item a lens drew, also after a slow load", async () => {
    const r = new Renderers().vocabulary({ halyardManifest: 1, vocabulary: "x", lenses: { "board@1": { props: {} } }, blocks: {} });
    // Neither the lens nor the core names these elements; the core finds them by their attribute.
    r.lens("x.board@1", (v) => ({ ok: true, value: v, problems: [] }), (it) =>
      html`${it.root.children.map((n) => html`<div data-x=${n.block!.id}><i data-hy-pair data-part=${n.block!.id}></i></div>`)}`);
    app.remove();
    for (const p of Object.values(served)) p.lens = "x.board@1";
    app.renderers = r;
    document.body.append(app);
    await settle();
    const part = (): (string | undefined)[] => [...document.querySelectorAll<HTMLElement>("[data-part]")].filter((el) => el.style.getPropertyValue("view-transition-name")).map((el) => el.dataset.part);
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      return this.dataset.part ? new DOMRect(10, 100, 40, 40) : new DOMRect(0, 0, 0, 0);
    });
    slow = 15;
    const seen: unknown[] = [];
    const start = (document as unknown as { startViewTransition: (u: () => Promise<void>) => unknown }).startViewTransition;
    (document as unknown as Record<string, unknown>).startViewTransition = (u: () => Promise<void>) => {
      seen.push(part());
      return start(async () => {
        await u();
        seen.push(part());
      });
    };
    await press("Open");
    await settle();
    expect(seen).toEqual([["row"], ["whole"]]);
  });

  it("does not let an item of another size stretch", async () => {
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      return new DOMRect(10, 100, this.dataset.hyId === "whole" ? 600 : 200, 40);
    });
    await press("Open");
    expect(runs[0]!.names[1]).toEqual([]);
  });

  it("moves nothing that is not whole on screen", async () => {
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(() => new DOMRect(10, -20, 200, 40));
    await press("Open");
    expect(runs[0]!.names).toEqual([[], []]);
  });

  it("does not animate a replaced entry, a task or a page that failed", async () => {
    await press("Task");
    expect(app.querySelector("dialog.hy-task")).not.toBeNull();
    app.querySelector<HTMLButtonElement>("dialog.hy-task .hy-close")!.click();
    await settle();
    await press("Gone");
    await back();
    expect(title()).toBe("List");
    await press("Swap");
    expect(title()).toBe("Item");
    expect(runs).toHaveLength(0);
  });

  it("does not animate with reduced motion or without browser support", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }));
    await press("Open");
    expect(title()).toBe("Item");
    expect(runs).toHaveLength(0);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    delete (document as unknown as Record<string, unknown>).startViewTransition;
    await back();
    expect(title()).toBe("List");
  });

  it("drops a click on the old page until the new one is drawn, and a press ends the motion", async () => {
    [...app.querySelectorAll<HTMLButtonElement>(".hy-header .hy-menu-item")].find((b) => b.textContent?.trim() === "Open")!.click();
    await vi.waitFor(() => expect(runs).toHaveLength(1), { interval: 1 });
    expect(title()).toBe("List");
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    app.querySelector('[data-hy-id="other"]')!.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    await settle();
    expect(title()).toBe("Item");
    expect(runs[0]!.skipped).toBe(false);
    document.documentElement.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(runs[0]!.skipped).toBe(true);
    expect(names()).toEqual([]);
  });

  it("ends the motion when the token changes or the app leaves", async () => {
    await press("Open");
    app.token = "next";
    await settle();
    expect(runs[0]!.skipped).toBe(true);
    await back();
    expect(runs[1]!.skipped).toBe(false);
    app.remove();
    expect(runs[1]!.skipped).toBe(true);
    expect(document.documentElement.classList.contains("hy-turning")).toBe(false);
  });

  it("draws the page when the browser skips the transition", async () => {
    failReady = true;
    await press("Open");
    expect(title()).toBe("Item");
  });

  it("starts a new page at the top and goes back to the old position", async () => {
    let y = 900;
    vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
    vi.spyOn(window, "scrollTo").mockImplementation(((o: ScrollToOptions) => (y = o.top!)) as typeof window.scrollTo);
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(() => new DOMRect(0, -y, 100, 40));
    await press("Open");
    expect(y).toBe(0);
    y = 70;
    await back();
    expect(y).toBe(900);
  });

  it("leaves a step to the browser that already animated it, and gives the scroll position back", async () => {
    app.remove();
    app.routing = "hash";
    document.body.append(app);
    await settle();
    expect(history.scrollRestoration).toBe("manual");
    window.dispatchEvent(new Event("scroll"));
    await wait(230);
    expect((history.state as { scrolls: unknown }).scrolls).toEqual([[(history.state as { stack: { key: string }[] }).stack[0]!.key, 0]]);
    const list = structuredClone(history.state) as unknown;
    await press("Open");
    expect(runs).toHaveLength(1);
    const pop = new PopStateEvent("popstate", { state: list });
    Object.defineProperty(pop, "hasUAVisualTransition", { value: true });
    window.dispatchEvent(pop);
    await settle();
    expect(title()).toBe("List");
    expect(runs).toHaveLength(1);
    app.remove();
    expect(history.scrollRestoration).toBe("auto");
  });

  it("gives the host page its own scroll setting back", async () => {
    app.remove();
    history.scrollRestoration = "manual";
    app.routing = "hash";
    document.body.append(app);
    await settle();
    app.remove();
    expect(history.scrollRestoration).toBe("manual");
    history.scrollRestoration = "auto";
  });

  it("does not animate a new state of one page", async () => {
    app.requestUpdate();
    await settle();
    expect(runs).toHaveLength(0);
  });

  it("does not animate in a hidden document or under a modal dialog", async () => {
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await press("Open");
    expect(title()).toBe("Item");
    hidden.mockRestore();
    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    await back();
    expect(title()).toBe("List");
    dialog.remove();
    expect(runs).toHaveLength(0);
  });

  it("does not animate in a shadow root", async () => {
    app.remove();
    const host = document.createElement("div");
    document.body.append(host);
    app.renderers = new Renderers();
    host.attachShadow({ mode: "open" }).append(app);
    await settle();
    await press("Open");
    expect(title()).toBe("Item");
    expect(runs).toHaveLength(0);
    host.remove();
  });

  it("ends the motion when the page is gone or the server changes", async () => {
    await press("Open");
    const on = (app as unknown as { lastBase: { ctx: { session: object } } }).lastBase;
    Object.defineProperty(on.ctx.session, "gone", { value: true, configurable: true });
    app.requestUpdate();
    await settle();
    expect(runs[0]!.skipped).toBe(true);
    delete (on.ctx.session as { gone?: unknown }).gone;
    await back();
    expect(runs[1]!.skipped).toBe(false);
    app.server = "http://127.0.0.1:1/h/";
    await settle();
    expect(runs[1]!.skipped).toBe(true);
  });

  it("does not drop a click outside the app", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    [...app.querySelectorAll<HTMLButtonElement>(".hy-header .hy-menu-item")].find((b) => b.textContent?.trim() === "Open")!.click();
    await vi.waitFor(() => expect(runs).toHaveLength(1), { interval: 1 });
    expect(title()).toBe("List");
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    outside.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    outside.remove();
    await settle();
  });
});

describe("a turn", () => {
  const list = (n: number): Page => ({
    halyard: "2.1", path: "/p", title: "P", position: "1",
    blocks: Array.from({ length: n }, (_, i) => ({ id: `b${i}`, type: "halyard.entry@1", label: "B", match: `k${i}` })),
  });
  const root = (n: number): HTMLElement => {
    const el = document.createElement("div");
    for (let i = 0; i < n; i++) el.append(Object.assign(document.createElement("p"), { id: `e${i}` }));
    [...el.children].forEach((c, i) => c.setAttribute("data-hy-id", `b${i}`));
    document.body.append(el);
    return el;
  };
  let first: FakeTransition;
  const turn = (n: number, draw: (to: HTMLElement) => Element | null): { from: HTMLElement; to: HTMLElement; turn: Turn } => {
    const from = root(n);
    const to = root(n);
    return { from, to, turn: new Turn({ from, old: list(n), next: list(n), moves: true, draw: () => draw(to), free: () => ({ top: 0, bottom: 500 }) }) };
  };

  beforeEach(() => {
    (document as unknown as Record<string, unknown>).startViewTransition = (u: () => Promise<void>) => (first = new FakeTransition(u, false));
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(10, 100, 200, 40));
  });
  afterEach(() => {
    document.body.replaceChildren();
    document.documentElement.className = "";
    delete (document as unknown as Record<string, unknown>).startViewTransition;
    vi.restoreAllMocks();
  });

  it("moves at most twelve items", async () => {
    turn(20, (to) => to);
    expect(first.names[0]).toHaveLength(12);
    await first.ready;
    expect(first.names[1]).toHaveLength(12);
  });

  it("walks a page a fixed number of times, however many items are off screen", () => {
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(() => new DOMRect(10, 900, 200, 40));
    const walks = vi.spyOn(Element.prototype, "querySelectorAll");
    const count = (n: number): number => {
      walks.mockClear();
      turn(n, (to) => to);
      return walks.mock.calls.length;
    };
    expect(count(400)).toBe(count(10));
  });

  it("rejects when drawing fails, and leaves nothing behind", async () => {
    const t = turn(1, () => {
      throw new Error("no");
    });
    await expect(t.turn.drawn).rejects.toThrow("no");
    expect(t.turn.waiting).toBe(false);
    expect(first.skipped).toBe(true);
    expect(names()).toEqual([]);
    expect(document.documentElement.classList.contains("hy-turning")).toBe(false);
  });

  it("does not wait long for a component, nor fail with it", async () => {
    const part = (done: Promise<unknown>): HTMLElement => Object.assign(document.createElement("x-part"), { isUpdatePending: true, updateComplete: done });
    const start = Date.now();
    turn(1, (to) => (to.append(part(new Promise(() => {}))), to));
    await first.ready;
    expect(Date.now() - start).toBeGreaterThanOrEqual(95);
    expect(first.names[1]).toEqual(["b0=hy-turn-1"]);
    document.body.replaceChildren();
    const failed = Promise.reject(new Error("late"));
    failed.catch(() => {});
    turn(1, (to) => (to.append(part(failed)), to));
    await expect(first.ready).resolves.toBeUndefined();
    expect(first.names[1]).toHaveLength(1);
  });
});
