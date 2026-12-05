import { useEffect, useState } from 'react';

type Listener = () => void;
const listeners = new Set<Listener>();
let version = 0;

/** Call after any write so mounted screens re-query. */
export function emitDataChanged() {
  version++;
  listeners.forEach((l) => l());
}

/** Subscribe outside React (services). Returns an unsubscribe function. */
export function onDataChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useDataVersion(): number {
  const [v, setV] = useState(version);
  useEffect(() => {
    const l = () => setV(version);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return v;
}
