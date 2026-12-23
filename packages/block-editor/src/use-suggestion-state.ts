import { useCallback, useId, useState, useSyncExternalStore } from "react";
import { createSuggestionStore } from "./suggestion/store";

export function useSuggestionState() {
  const [store] = useState(createSuggestionStore);
  const suggestion = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const listboxId = useId();
  const optionId = useCallback(
    (index: number) => `${listboxId}-option-${index}`,
    [listboxId],
  );
  return { store, suggestion, listboxId, optionId };
}
