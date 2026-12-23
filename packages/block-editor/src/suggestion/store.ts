import {
  CLOSED_SUGGESTION,
  type SuggestionSession,
  type SuggestionSnapshot,
} from "./snapshot";

export {
  CLOSED_SUGGESTION,
  type SuggestionMenuItem,
  type SuggestionSession,
  type SuggestionSnapshot,
} from "./snapshot";

const KEY = {
  down: "ArrowDown",
  up: "ArrowUp",
  enter: "Enter",
  tab: "Tab",
} as const;

export interface SuggestionStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => SuggestionSnapshot;
  start: (session: SuggestionSession) => void;
  update: (
    owner: string,
    next: Pick<SuggestionSnapshot, "items" | "loading" | "query">,
  ) => void;
  fail: (owner: string) => void;
  exit: (owner: string) => void;
  activate: (index: number) => void;
  choose: (index: number) => void;
  handleKey: (owner: string, event: KeyboardEvent) => boolean;
}

function wrap(index: number, length: number): number {
  return (index + length) % length;
}

export function createSuggestionStore(): SuggestionStore {
  let snapshot = CLOSED_SUGGESTION;
  let session: SuggestionSession | null = null;
  const listeners = new Set<() => void>();

  const set = (next: SuggestionSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const choose = (index: number) => {
    const item = snapshot.items[index];
    if (session === null || item === undefined) return;
    session.choose(item);
  };

  const move = (delta: number) => {
    const length = snapshot.items.length;
    if (!length) return;
    set({
      ...snapshot,
      activeIndex: wrap(snapshot.activeIndex + delta, length),
    });
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    start: (next) => {
      session = next;
      set({
        ...CLOSED_SUGGESTION,
        open: true,
        owner: next.owner,
        type: next.type,
        kind: next.kind,
        container: next.container,
        loading: true,
      });
    },
    update: (owner, next) => {
      if (snapshot.owner !== owner) return;
      const queryChanged = next.query !== snapshot.query;
      const lastIndex = Math.max(next.items.length - 1, 0);
      const activeIndex = queryChanged
        ? 0
        : Math.min(snapshot.activeIndex, lastIndex);
      // A failure stays shown until the next search starts loading.
      const error = snapshot.error && !next.loading;
      set({ ...snapshot, ...next, activeIndex, error });
    },
    fail: (owner) => {
      if (snapshot.owner !== owner) return;
      set({ ...snapshot, error: true });
    },
    exit: (owner) => {
      if (snapshot.owner !== owner) return;
      session = null;
      set(CLOSED_SUGGESTION);
    },
    activate: (index) => {
      if (index === snapshot.activeIndex) return;
      set({ ...snapshot, activeIndex: index });
    },
    choose,
    handleKey: (owner, event) => {
      if (snapshot.owner !== owner || event.isComposing) return false;
      switch (event.key) {
        case KEY.down:
          move(1);
          return true;
        case KEY.up:
          move(-1);
          return true;
        case KEY.enter:
        case KEY.tab:
          if (!snapshot.items.length) return false;
          choose(snapshot.activeIndex);
          return true;
        default:
          return false;
      }
    },
  };
}
