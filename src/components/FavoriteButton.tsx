import { StarGlyph } from '@/components/ui/icons';

// The star on a movement or subroutine row, in the picker and the Library. No
// `hill-btn`: its pressed state fills the whole button with accent, and in a
// list of rows a column of black squares would shout over the names. The glyph
// fills instead, so the state reads without colour.
export function FavoriteButton({ name, on, onToggle }: { name: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`Favorite ${name}`}
      onClick={onToggle}
      className={`flex min-h-11 w-11 shrink-0 items-center justify-center transition-colors hover:text-fg ${
        on ? 'text-fg' : 'text-faint'
      }`}
    >
      <StarGlyph on={on} className="h-[1.15rem] w-[1.15rem]" />
    </button>
  );
}
