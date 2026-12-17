import { useSyncExternalStore } from "react";

// A tab can unmount while the server is still saving its changes.
const pending = new Map<number, number>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function changeCount(id: number, delta: number) {
  const count = (pending.get(id) ?? 0) + delta;
  if (count) pending.set(id, count);
  else pending.delete(id);
  listeners.forEach(listener => listener());
}

export async function trackTransactionWrite<T>(id: number, save: () => Promise<T>): Promise<T> {
  changeCount(id, 1);
  try {
    return await save();
  } finally {
    changeCount(id, -1);
  }
}

export function useTransactionSaving(id: number) {
  return useSyncExternalStore(subscribe, () => pending.has(id));
}
