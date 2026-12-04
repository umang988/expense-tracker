import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useDataVersion } from './events';

/**
 * Runs `load` when the screen gains focus and whenever data changes; re-runs when deps change.
 * Returns [data, reload, loaded]. `loaded` turns true after the first load and stays true, so
 * screens can show empty states without flashing them while the first query resolves.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], initial: T): [T, () => void, boolean] {
  const version = useDataVersion();
  const [data, setData] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  // Primitive deps (ids, strings, timestamps) folded into one stable key.
  const depsKey = JSON.stringify(deps);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      load()
        .then((d) => {
          if (!alive) return;
          setData(d);
          setLoaded(true);
        })
        .catch((e) => console.warn(e));
      return () => {
        alive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [version, tick, depsKey]),
  );

  return [data, () => setTick((t) => t + 1), loaded];
}
