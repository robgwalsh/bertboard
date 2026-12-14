/**
 * jsdom has no ResizeObserver, and no layout to watch. This one reports once,
 * as a browser does when an element starts being observed, unless it was
 * disconnected first. It says nothing of any size, as jsdom lays nothing out.
 */
export class FakeResizeObserver implements ResizeObserver {
  readonly #callback: ResizeObserverCallback;
  #observing = false;

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
  }

  observe(): void {
    this.#observing = true;
    queueMicrotask(() => {
      if (this.#observing) {
        this.#callback([], this);
      }
    });
  }

  unobserve(): void {
    this.#observing = false;
  }

  disconnect(): void {
    this.#observing = false;
  }
}
