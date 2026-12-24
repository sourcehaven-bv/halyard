import { pair, type Page } from "@sourcehaven/halyard";
import { drawn, markedItems, markItems } from "./items.js";

/** The most items that move in one turn. */
const MAX_MOVES = 12;
/** How long a turn waits for components that draw after the app does. */
const LATE_MS = 100;
/** The class of the root element while a turn runs. All style rules of a turn hang on it. */
const TURNING = "hy-turning";

/** The part of the browser's ViewTransition that a turn uses. */
interface Transition {
  readonly ready: Promise<unknown>;
  readonly finished: Promise<unknown>;
  readonly updateCallbackDone?: Promise<unknown>;
  skipTransition(): void;
}

type StartTransition = (update: () => Promise<void>) => Transition;

/** What a turn needs to know of the app. */
export interface TurnSides {
  /** The root of the page on view, and that page. */
  from: Element;
  old: Page;
  next: Page;
  /** Whether paired items may move. */
  moves: boolean;
  /** Draws the new page at once, and returns its root, or null when it is not there. */
  draw(): Element | null;
  /** The window without the bars that stay, as top and bottom. */
  free(): { top: number; bottom: number };
}

/** The element of an item that moves, and whether it is only a part of the item. */
interface Mover {
  el: HTMLElement;
  part: boolean;
  box: DOMRect;
}

/** Whether el can take part in a turn: the browser has them, motion is welcome, and nothing modal is open. */
export function canTurn(el: Element): boolean {
  return (
    typeof (document as { startViewTransition?: unknown }).startViewTransition === "function" &&
    document.visibilityState === "visible" &&
    !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches &&
    // Names in a shadow root do not reach the document's pictures.
    el.getRootNode() === document &&
    !document.querySelector("dialog[open]")
  );
}

/**
 * The change from one page to another, drawn with the browser's view
 * transition. The document fades, and items that stand for the same thing
 * (spec 4.5) move from their old to their new place.
 */
export class Turn {
  /** Resolves once the new page is drawn; it does not wait for the motion. Rejects when drawing fails. */
  readonly drawn: Promise<void>;
  /** Whether the old page is still on view, so input would act on a page that is on its way out. */
  waiting = true;
  private transition: Transition | null = null;
  private named: HTMLElement[] = [];
  private over = false;

  constructor(private readonly sides: TurnSides) {
    const movers = sides.moves ? this.movers() : [];
    // Names are counters: a match key or an id never becomes CSS.
    movers.forEach(([, m], i) => this.name(m.el, i));
    document.documentElement.classList.add(TURNING);
    let settle!: { resolve: () => void; reject: (e: unknown) => void };
    this.drawn = new Promise<void>((resolve, reject) => (settle = { resolve, reject }));
    const update = async (): Promise<void> => {
      let root: Element | null;
      this.clearNames();
      try {
        root = sides.draw();
      } catch (e) {
        settle.reject(e);
        this.end();
        return;
      } finally {
        this.waiting = false;
      }
      settle.resolve();
      if (!root || !movers.length || this.over) return;
      // A component that fails to draw is no reason to stop: its item then does not move.
      await Promise.race([drawn(root).catch(() => {}), new Promise((r) => setTimeout(r, LATE_MS))]);
      if (this.over) return;
      markItems(root, sides.next);
      const find = finder(root, sides.free());
      movers.forEach(([id, old], i) => {
        const now = find(id);
        if (now && fits(old, now)) this.name(now.el, i);
      });
    };
    try {
      this.transition = (document as unknown as { startViewTransition: StartTransition }).startViewTransition(update);
    } catch {
      void update();
      this.end();
      return;
    }
    // A skipped turn rejects `ready`. That is no fault.
    this.transition.ready.catch(() => {});
    this.transition.updateCallbackDone?.catch(() => {});
    void this.transition.finished.catch(() => {}).then(() => this.end());
  }

  /** Ends the motion now. The new page is still drawn when it was not yet. */
  end(): void {
    if (this.over) return;
    this.over = true;
    this.clearNames();
    document.documentElement.classList.remove(TURNING);
    this.transition?.skipTransition();
  }

  /** The old items that move, each with the id of its new item. */
  private movers(): [string, Mover][] {
    const { from: root, old, next } = this.sides;
    const pairs = pair(old, next, false);
    if (!pairs.length) return [];
    // The old page is inert while the new one loads, and nothing inert stands for an item. The user still sees it, so it counts here.
    const held = root.querySelector(":scope > .hy-page[inert]");
    held?.removeAttribute("inert");
    markItems(root, old);
    held?.setAttribute("inert", "");
    const find = finder(root, this.sides.free());
    const out: [string, Mover][] = [];
    for (const [from, to] of pairs) {
      const m = find(from);
      if (m) out.push([to, m]);
      if (out.length === MAX_MOVES) break;
    }
    return out;
  }

  private name(el: HTMLElement, i: number): void {
    el.style.setProperty("view-transition-name", `hy-turn-${i + 1}`);
    this.named.push(el);
  }

  private clearNames(): void {
    for (const el of this.named) el.style.removeProperty("view-transition-name");
    this.named = [];
  }
}

/**
 * Finds what moves for an item under root: its marked part, else the item.
 * Null when it is not whole in the free area. It walks the page once, so a
 * long list does not make each lookup slower.
 */
function finder(root: Element, free: { top: number; bottom: number }): (id: string) => Mover | null {
  const items = markedItems(root);
  const parts = new Map<Element, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>("[data-hy-pair]")) {
    const item = el.closest("[data-hy-id]");
    if (item && !parts.has(item)) parts.set(item, el);
  }
  return (id) => {
    const item = items.get(id);
    if (!item) return null;
    const part = parts.get(item);
    const el = part ?? item;
    const box = el.getBoundingClientRect();
    const whole = box.width > 0 && box.height > 0 && box.top >= free.top && box.bottom <= free.bottom && box.left >= 0 && box.right <= window.innerWidth;
    return whole ? { el, part: !!part, box } : null;
  };
}

/** Whether moving a to b does not stretch what is in it: equal proportions for a part, equal size for an item. */
function fits(a: Mover, b: Mover): boolean {
  if (a.part !== b.part) return false;
  if (a.part) return Math.abs(a.box.width / a.box.height - b.box.width / b.box.height) < 0.05;
  return Math.abs(a.box.width - b.box.width) <= 1 && Math.abs(a.box.height - b.box.height) <= 1;
}
