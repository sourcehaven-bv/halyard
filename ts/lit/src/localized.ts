import { LitElement } from "lit";

/** Child updates run independently of the app's Lit update. */
export class LocalizedElement extends LitElement {
  protected runLocalized<T>(draw: () => T): T {
    const app = this.closest<HTMLElement & { runLocalized?<R>(fn: () => R): R }>("halyard-app");
    return app?.runLocalized ? app.runLocalized(draw) : draw();
  }

  protected override performUpdate(): void {
    this.runLocalized(() => super.performUpdate());
  }
}
