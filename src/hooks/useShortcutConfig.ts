import { useSyncExternalStore } from 'react';
import {
  DEFAULT_SHORTCUTS,
  loadShortcutMap,
  saveShortcutMap,
  SHORTCUT_DEFINITION_MAP,
  SHORTCUT_DEFINITIONS,
  ShortcutActionId,
  ShortcutMap,
} from '../utils/shortcuts';

let currentMap: ShortcutMap = loadShortcutMap();
const listeners = new Set<() => void>();

function commit(nextMap: ShortcutMap): void {
  currentMap = nextMap;
  saveShortcutMap(nextMap);
  for (const listener of listeners) {
    listener();
  }
}

export const shortcutConfigActions = {
  getSnapshot(): ShortcutMap {
    return currentMap;
  },

  findConflict(
    binding: string,
    excludeActionId: ShortcutActionId
  ): ShortcutActionId | null {
    for (const def of SHORTCUT_DEFINITIONS) {
      if (def.id === excludeActionId) continue;
      if (currentMap[def.id] === binding) {
        return def.id;
      }
    }
    return null;
  },

  setBinding(actionId: ShortcutActionId, binding: string | null): void {
    if (currentMap[actionId] === binding) return;
    commit({
      ...currentMap,
      [actionId]: binding,
    });
  },

  setBindingWithOverride(
    actionId: ShortcutActionId,
    binding: string,
    conflictActionId: ShortcutActionId | null
  ): void {
    const next: ShortcutMap = {
      ...currentMap,
      [actionId]: binding,
    };
    if (conflictActionId && conflictActionId !== actionId) {
      next[conflictActionId] = null;
    }
    commit(next);
  },

  clearBinding(actionId: ShortcutActionId): void {
    if (currentMap[actionId] === null) return;
    commit({
      ...currentMap,
      [actionId]: null,
    });
  },

  resetAction(actionId: ShortcutActionId): {
    conflictActionId: ShortcutActionId | null;
    defaultBinding: string | null;
  } {
    const defaultBinding = SHORTCUT_DEFINITION_MAP[actionId].defaultBinding;
    if (defaultBinding) {
      const conflictId = shortcutConfigActions.findConflict(
        defaultBinding,
        actionId
      );
      if (conflictId) {
        return { conflictActionId: conflictId, defaultBinding };
      }
    }
    shortcutConfigActions.setBinding(actionId, defaultBinding);
    return { conflictActionId: null, defaultBinding };
  },

  resetAll(): void {
    commit({ ...DEFAULT_SHORTCUTS });
  },
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useShortcutConfig(): ShortcutMap {
  return useSyncExternalStore(
    subscribe,
    shortcutConfigActions.getSnapshot,
    shortcutConfigActions.getSnapshot
  );
}
