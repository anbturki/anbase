---
name: anbase-hooks
description: Use `@anbase/hooks` for small, independent, SSR-safe browser utility hooks - useMediaQuery, useMobile, useDebounce, useLocalStorageState, useUrlState, useCopyToClipboard, usePrefersReducedMotion, useCursor, useMediaPermission, and createValueStore with useStoreValue/useStoreSelector. No data-fetching concern (that's `@anbase/query`). Load when asked for a media-query hook, a mobile-breakpoint check, a debounced value, localStorage-backed state, a single URL search-param as state, a copy-to-clipboard action, a reduced-motion check, stepping one-at-a-time through a paged/incrementally-loaded list (a review queue, a card stack, a next-question flow), checking/requesting camera or microphone permission for a call, recording or voice note, or a value that changes every frame (a playhead, scroll position, pointer, countdown) that must not re-render a whole tree - these should be imported, never hand-rolled per project.
---

# @anbase/hooks

Small, independent browser utility hooks. Every hook is SSR-safe: it returns
a sensible default on the server and moves to the real value once the client
owns the render, never reading a browser global during the initial render
pass.
Deliberately excludes anything data-fetching related - see `@anbase/query`
for `useApiQuery`/`useApiMutation`.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports

One hook per file, each `use-<name>.ts`:

- `useMediaQuery(query, { defaultMatches? }): boolean` - wraps
  `window.matchMedia` on `useSyncExternalStore`, subscribing to `change`.
  `defaultMatches` (default `false`) is what the query reports on the server
  and on the first client render.
- `useMobile(breakpointPx?, options?): boolean` - built on `useMediaQuery`,
  default breakpoint `DEFAULT_MOBILE_BREAKPOINT_PX` (768).
- `useDebounce<T>(value: T, delayMs?: number): T` - default delay
  `DEFAULT_DEBOUNCE_DELAY_MS` (300).
- `useLocalStorageState<T>(key, initialValue): [T, setter]` -
  JSON-serialized, syncs across tabs via the `storage` event.
- `useUrlState<T extends string>(key, defaultValue): [T, setter]` - one URL
  search-param as state, via `URLSearchParams` + `history.replaceState` -
  framework-agnostic, not coupled to Next.js's router hooks.
- `useCopyToClipboard(resetMs?): { copied, copy }` - `copy(text)` writes via
  `navigator.clipboard`, flips `copied` for `resetMs` (default
  `DEFAULT_COPY_RESET_MS`, 1200). Guards `navigator.clipboard` being
  undefined (a non-secure context) rather than throwing on click - `copy()`
  is then a silent no-op. Backs `@anbase/components`' `CopyButton`.
- `usePrefersReducedMotion(): boolean` - thin wrapper on `useMediaQuery`
  against `(prefers-reduced-motion: reduce)`.
- `useCursor<T>(source: PagedSource<T>, options?): { current, position, next, reset, isWaiting }` -
  steps one item at a time through a `PagedSource<T>` (`{ items, hasMore,
  isLoadingMore, loadMore }` - a TanStack infinite query, a plain array with
  `hasMore: false`, or a hand-rolled loader; the hook never knows which).
  `wrap` defaults to `true` - stopping at the end is the special case, not
  the default. `prefetchWithin` (default `0`) calls `loadMore` that many
  items before the boundary instead of only on reaching it. `resetKey`
  resets to the first item when it changes (a new filter is a new pool).
  Past the end while `hasMore` is still true, `current` is `undefined` and
  `isWaiting` is `true` rather than the cursor refusing to move. The pure
  step function underneath, `advanceCursor(index, total, hasMore, options)`,
  is exported separately so the three branches (advance / fetch-and-wait /
  wrap-or-stop) are testable without React.
- `useMediaPermission(kind: "microphone" | "camera", options?): { state, request, isRequesting, canRequest }` -
  reads and requests camera/microphone permission through a swappable
  `MediaPermissionPort` (default `browserMediaPermission()`, swapped in
  tests or on React Native). `state` is one of `MEDIA_PERMISSION_STATES`
  (`checking` while unread, `prompt`, `granted`, `denied`, `no-device`,
  `unavailable`, or `failed`) - deliberately not the Permissions API's own
  three-value `PermissionState`, since `no-device`/`unavailable`/`failed`
  only `getUserMedia` can tell you, and collapsing them onto `denied` puts
  "allow the microphone" copy in front of someone with no microphone.
  `canRequest` is derived (`prompt`/`no-device`/`failed` only) so a `denied`
  state can never render an enabled button - script cannot re-prompt past a
  denial, only the browser's own site settings can. `request()` calls
  `getUserMedia` and immediately stops every returned track, so the
  browser's recording indicator never stays lit for a permission check.
  `browserMediaPermission({ recheckOnVisible? })` (default `true`) re-reads
  on tab-visible because `PermissionStatus`'s `change` event **never fires
  on Safari** (WebKit bug 259432, open since 2023) - it is the only way a
  grant made in Safari's site settings is ever noticed.

- `createValueStore<T>(initial, options?): ValueStore<T>` - one value held
  outside React state: `get()`, `getInitial()` (the value it was created
  with), `set(next)` (notifies only when unchanged, `Object.is` by default -
  `options.equals` overrides it) and `subscribe(listener)` returning an
  unsubscribe function.
- `useStoreValue(store): T` - the current value; re-renders on every change.
- `useStoreSelector(store, select, isEqual?): S` - `select(value)`; re-renders
  only when that result changes. Without `isEqual`, `S` must be a
  `StoreSelection` (`string | number | boolean | bigint | symbol | undefined
  | null`), compared by `Object.is`; pass `isEqual` to select anything else
  (a stable object reference, for example) with a comparison that fits it.
  See "Values that change every frame" below.

Peers on `react` only - no other runtime dependency.

### Seed `defaultMatches` when you server-render a branch on it

The hook reads its snapshot during render, so once the client owns the render
there is no post-mount correction. Server rendering is the exception, and it
is the caller's problem to solve: viewport width is not knowable server-side,
so React renders `defaultMatches` on the server, hydrates with the same value
(it must match, per react.dev/reference/react/useSyncExternalStore), and only
then sees the real one.

That is invisible for styling. It is visible when a component *branches its
tree* on the result - `Sidebar` renders a `Sheet` on mobile and an inline
panel on desktop, so a mobile visitor on the `false` default gets the desktop
panel mounted, then unmounted and replaced. Seed it from a UA hint or a stored
preference when you SSR such a branch.

### Values that change every frame

Use a value store for a value that changes many times a second (a video
playhead, a scroll position, a pointer, a countdown). Held in `useState` high
in the tree, every change re-renders the whole subtree; in a store, only the
components that read it re-render, and a `useStoreSelector` reader re-renders
only when its derived value flips (a timeline row asking "is this layer on
screen" re-renders twice per pass, not 60 times a second). For a value that
changes on user action, plain `useState` is still the right tool.

```tsx
"use client";

import { useEffect } from "react";
import { createValueStore, useStoreSelector, useStoreValue, type ValueStore } from "@anbase/hooks";

function Playhead({ store }: { store: ValueStore<number> }) {
  const frame = useStoreValue(store); // re-renders every frame: keep this leaf small
  return <div style={{ translate: `${frame}px 0` }} />;
}

function LayerRow({ store, start, end }: { store: ValueStore<number>; start: number; end: number }) {
  const visible = useStoreSelector(store, (frame) => frame >= start && frame < end);
  return <Row highlighted={visible} />; // re-renders only when `visible` flips
}

function Editor({ store }: { store: ValueStore<number> }) {
  // The animation loop writes the store, never React state. It belongs in an
  // effect: requestAnimationFrame does not exist during SSR, and the effect's
  // cleanup stops the loop when the editor unmounts.
  useEffect(() => {
    let frameId = requestAnimationFrame(tick);
    function tick() {
      store.set(store.get() + 1);
      frameId = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frameId);
  }, [store]);

  return <Playhead store={store} />;
}
```

- `select` may be an inline function that closes over props: React reads the
  latest one on every render, and the subscription depends on the store
  alone, so a new `select` each render never resubscribes. A stable `select`
  (declared outside the component, or `useCallback`) saves React re-reading
  the snapshot on commit, nothing more.
- `useStoreSelector`'s default comparison is `Object.is`, so `select` must
  return a primitive. To select something else (a stable object reference,
  for example), pass a third `isEqual` argument: `useStoreSelector(store,
  (s) => ({ x: s.x, y: s.y }), shallowEqual)`. `createValueStore(initial, {
  equals })` takes the same kind of override for when `set()` should notify.
- SSR: both hooks use `getInitial()` as the server snapshot, so the server and
  hydration render the value the store was created with, and the client moves
  to `get()` right after. A subtree hydrated late (behind `Suspense`) still
  matches the server HTML even when the store moved before it hydrated. Seed
  the value the server should render through `createValueStore(initial)`,
  never a `set()` before rendering.
- A module-level store is shared by every request on a server. Create one per
  request or per editor (a provider, `useState(() => createValueStore(0))`)
  when its value differs between users.

## Usage

From the packages' own tests (`packages/hooks/tests/`):

```tsx
import { useDebounce, DEFAULT_DEBOUNCE_DELAY_MS } from "@anbase/hooks";

function SearchBox() {
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, 300); // waits 300ms of quiet before updating
  // fetch/filter using debouncedQuery, not query
}
```

```tsx
import { useMobile } from "@anbase/hooks";

const isMobile = useMobile(); // true when viewport <= 768px
const isCompact = useMobile(1024); // custom breakpoint
```

```tsx
import { useLocalStorageState } from "@anbase/hooks";

const [theme, setTheme] = useLocalStorageState("theme", "light");
setTheme("dark"); // persists to localStorage, syncs across open tabs
setTheme((previous) => (previous === "light" ? "dark" : "light")); // functional updater, same as useState
```

```tsx
import { useUrlState } from "@anbase/hooks";

const [tab, setTab] = useUrlState("tab", "overview"); // reads ?tab=..., writes via history.replaceState
```

```tsx
import { useCursor, type PagedSource } from "@anbase/hooks";

function useNumberSource(filters: Filters): PagedSource<PhoneNumber> {
  const query = useInfiniteQuery(/* ... */);
  return {
    items: query.data?.pages.flat() ?? [],
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
    loadMore: query.fetchNextPage,
  };
}

function NumberPicker({ filters }: { filters: Filters }) {
  const source = useNumberSource(filters);
  const { current, next, isWaiting } = useCursor(source, { resetKey: filters });
  // renders `current`, disables the button while `isWaiting`, calling
  // `next()` wraps back to the first number once the pool is exhausted
}
```

```tsx
import { useMediaPermission } from "@anbase/hooks";

function MicrophoneGate({ onGranted }: { onGranted: () => void }) {
  const { state, request, isRequesting, canRequest } =
    useMediaPermission("microphone");

  useEffect(() => {
    if (state === "granted") onGranted();
  }, [state]);

  if (state === "denied") return <p>Enable the microphone in site settings.</p>;
  if (state === "no-device") return <p>No microphone found.</p>;
  return (
    <button disabled={!canRequest || isRequesting} onClick={request}>
      {isRequesting ? "Asking..." : "Allow microphone"}
    </button>
  );
}
```

## Common mistakes

| Mistake | Fix |
|---|---|
| Reading `window`/`document`/`localStorage` directly in a component body for SSR-rendered pages | Use the matching hook here - each already guards `typeof window === "undefined"` and syncs post-mount |
| Hand-rolling a debounce with `setTimeout`/`useRef` per component | `useDebounce` already exists, tested, with a named default delay constant |
| Coupling a URL-as-state need to `next/navigation`'s `useSearchParams`/`useRouter` when the code doesn't actually need Next's router (layout params, prefetching) | `useUrlState` is framework-agnostic and works outside the Next.js App Router too |
| Passing a plain object/array literal to `useLocalStorageState`'s functional updater form incorrectly (`setState(newValue)` when you meant to reference the previous value) | The setter accepts `T \| ((previous: T) => T)`, same contract as `useState` - use the callback form when the next value depends on the current one |
| Disabling the "next" control at the end of a `useCursor` list | `wrap` defaults to `true` on purpose - a control whose only affordance is "show me another" reading as broken at the end is the failure this hook exists to prevent. Pass `wrap: false` only when stopping is genuinely correct |
| Forgetting `resetKey` when a filter changes above a `useCursor` | The cursor keeps its index across renders by design (so a re-render mid-browse doesn't jump back to the start) - a new filter is a new pool and needs `resetKey` set to something that changes with it |
| Branching on `SecurityError` for a `getUserMedia` denial | That name is not what a permission denial rejects with in the current spec - it is `NotAllowedError`. `useMediaPermission`/`browserMediaPermission` already map this; don't re-derive it |
| Calling `getUserMedia` just to warm up permission and leaving the stream open | The browser's recording indicator stays lit over a page recording nothing. `browserMediaPermission`'s `request` already stops every track immediately after resolving |
| Subscribing to `PermissionStatus`'s `change` event and trusting it alone | It never fires on Safari (WebKit 259432) - a grant made in site settings is invisible until something else re-probes. `browserMediaPermission`'s default `recheckOnVisible` is the fix; don't turn it off without another plan for Safari |
| `useStoreSelector(store, (v) => ({ a: v.a, b: v.b }))` | Fails `tsc`: `select` must return a primitive. An object is a new value on every call, so every reader would re-render on every change, and React logs `The result of getSnapshot should be cached to avoid an infinite loop`. Select each field with its own `useStoreSelector`, or use `useStoreValue` |
| Calling `set()` with a mutated object (`point.x = 3; store.set(point)`) | `Object.is` sees the same object and notifies nobody. Pass a new object: `store.set({ ...point, x: 3 })` |
| Holding a per-frame value in `useState` or context at the top of a tree | Every frame re-renders everything under it. Put it in a `ValueStore` and read it in the leaves that need it |

## Don't hand-roll this

Don't write a fresh `matchMedia` wrapper, debounce hook, or localStorage-sync
hook per project - all four are small but easy to get the SSR-safety wrong
on (reading a browser global during the first render, forgetting the
`storage` event listener for cross-tab sync); this package already gets that
right, tested.

Don't hand-roll the advance/fetch/wrap decision for a one-at-a-time paged UI
either - `useCursor` exists specifically because the "stop at the end"
branch is the one every reimplementation gets wrong first.

Don't hand-roll camera/microphone permission handling either - it looks like
a five-line `getUserMedia` wrapper and is actually a seven-state machine over
`permissions.query`, `PermissionStatus`, and `getUserMedia` with a distinct
Safari trap and a distinct Firefox trap. `useMediaPermission` already gets
both right, tested.

Don't hand-roll an external store for per-frame values either - copies
usually leave out the server snapshot (SSR throws), select an object (every
reader re-renders anyway) or notify on unchanged values. `createValueStore`
with `useStoreSelector` gets all three right, tested.
