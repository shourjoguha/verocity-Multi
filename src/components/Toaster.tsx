import { useEffect, useState } from 'react';
import type { ToastAction, ToastType } from '@/lib/toast';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  action?: ToastAction;
}

const SHOWN_MS = 3200;
// Long enough to notice the wrong thing went and reach for Undo.
const SHOWN_WITH_ACTION_MS = 6000;

let counter = 0;

// Single listener for the toast bus; rendered once per page via Base.astro.
export default function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent<Omit<ToastItem, 'id'>>).detail;
      const id = ++counter;
      setItems((prev) => [...prev, { id, ...detail }]);
      setTimeout(
        () => setItems((prev) => prev.filter((t) => t.id !== id)),
        detail.action ? SHOWN_WITH_ACTION_MS : SHOWN_MS,
      );
    };
    window.addEventListener('verocity:toast', onToast as EventListener);
    return () => window.removeEventListener('verocity:toast', onToast as EventListener);
  }, []);

  // CSS entrance (`toast-in` in global.css), instant removal — the same
  // contract as the sheets. This island is on every page via Base.astro, so a
  // Motion import here put the whole library in every page's first load.
  return (
    // Clears the bottom tab bar (App.astro) and the home indicator, so a toast
    // never lands under either.
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[90] flex flex-col items-center gap-2 p-4">
      {items.map((t) => (
        <div
          key={t.id}
          role="status"
          // Taps pass through the message to whatever is under it: it sat over
          // the Logger's Log button and swallowed the tap. Only its own button
          // takes one.
          // A floating layer: the hairline is all that separates it now there
          // are no shadows, so both types keep one (the error toast's border
          // is its own fill, which keeps the two the same size).
          className={`toast-in flex max-w-sm items-center gap-3 rounded-control border px-4 py-2 text-sm ${
            t.type === 'error'
              ? 'border-accent bg-accent text-accent-fg'
              : 'border-border border-l-2 border-l-teal bg-surface text-fg'
          }`}
        >
          {t.message}
          {t.action ? (
            <button
              type="button"
              onClick={() => {
                t.action!.onClick();
                setItems((prev) => prev.filter((x) => x.id !== t.id));
              }}
              className="pointer-events-auto -my-2 -mr-4 min-h-11 shrink-0 px-4 font-bold underline underline-offset-4"
            >
              {t.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
