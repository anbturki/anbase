import { findRegistryItem, REGISTRY, REGISTRY_ITEM_IDS } from "../index";
import type { RegistryIndexEntry, RegistrySource } from "./types";

export const localRegistrySource: RegistrySource = {
  kind: "local",

  async index(): Promise<readonly RegistryIndexEntry[]> {
    return REGISTRY_ITEM_IDS.map((id) => {
      const item = REGISTRY[id];
      return { id: item.id, name: item.name, description: item.description };
    });
  },

  async item(id) {
    return findRegistryItem(id);
  },
};
