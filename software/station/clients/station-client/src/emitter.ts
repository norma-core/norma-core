export type Unsubscribe = () => void;

type Listener<T> = (event: T) => void;

/**
 * A minimal typed event source. It avoids DOM EventTarget on purpose so the
 * same code runs in Node, in a Web Worker and on the main thread.
 */
export class Emitter<Events extends object> {
  private readonly listeners = new Map<keyof Events, Set<Listener<never>>>();

  on<K extends keyof Events>(type: K, listener: Listener<Events[K]>): Unsubscribe {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    const target = set;
    target.add(listener as Listener<never>);
    return () => {
      target.delete(listener as Listener<never>);
    };
  }

  /** Whether anything would hear  now. */
  heard<K extends keyof Events>(type: K): boolean {
    return (this.listeners.get(type)?.size ?? 0) > 0;
  }

  protected emit<K extends keyof Events>(type: K, event: Events[K]): void {
    const set = this.listeners.get(type);
    // Copy first: a listener may unsubscribe while it is being notified.
    for (const listener of set ? [...set] : []) {
      (listener as Listener<Events[K]>)(event);
    }
  }
}
