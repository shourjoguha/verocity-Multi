import { useCallback, useEffect, useRef, useState } from 'react';
import { getFavoriteIds, setFavorite } from '@/lib/queries';
import { getCached, setCached } from '@/lib/queryCache';
import { toast } from '@/lib/toast';

const KEY = 'favorites';

// Starred movements and subroutines, shared by the Logger's picker, the Library
// and saved sessions. A tap shows at once and is undone with a message if the
// write fails, because a star that silently does not stick is worse than one
// that says so. `enabled` is false on the showcase, which has no owner.
export function useFavorites(enabled = true) {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  const ref = useRef(ids);
  // A star tapped before the first read lands is newer than that read.
  const touched = useRef(false);

  const apply = useCallback((next: ReadonlySet<string>) => {
    ref.current = next;
    setCached(KEY, [...next]);
    setIds(next);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const cached = getCached<string[]>(KEY);
    if (cached) apply(new Set(cached));
    getFavoriteIds().then((rows) => {
      if (active && rows && !touched.current) apply(new Set(rows));
    });
    return () => {
      active = false;
    };
  }, [enabled, apply]);

  const toggle = useCallback(
    (id: string) => {
      touched.current = true;
      const flip = (on: boolean) => {
        const next = new Set(ref.current);
        if (on) next.add(id);
        else next.delete(id);
        apply(next);
      };
      const on = !ref.current.has(id);
      flip(on);
      setFavorite(id, on).then((ok) => {
        if (ok) return;
        flip(!on);
        toast("Couldn't save that favorite. Check your connection and try again.", 'error');
      });
    },
    [apply],
  );

  return { favorites: ids, toggleFavorite: toggle };
}
