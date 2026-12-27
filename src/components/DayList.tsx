import type { CSSProperties } from 'react';
import type { Holiday, WorkoutLog } from '@/lib/types';
import { HOLIDAY_KINDS } from '@/app.config';
import { holidayDays, holidayLabel } from '@/lib/holidays';
import { HolidayGlyph } from '@/components/HolidayScene';
import { formatDuration } from '@/lib/format';
import { sessionTagColors } from '@/lib/tags';
import { sessionSets, sessionsLabel, type DayEntry } from '@/lib/dayLog';
import { REVIEW_MARK } from '@/components/friends/friendCopy';

// The Log tab's session list, one card per DAY. Every card shows the day's
// working sets and time while collapsed. A day with one session is a plain row
// and does not open; only a day with several sessions is a native <details>
// whose rows are the separate sessions. This replaced the per-session stacked
// bars: their widths were share of SETS, so every bar ran full width and a
// 45-minute session looked as long as a 100-minute one.

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });

/** A vertical 3px stripe, split top-to-bottom when several tags share it. */
function stripeStyle(colors: string[]): CSSProperties {
  if (colors.length <= 1) return { background: colors[0] ?? 'transparent' };
  const step = 100 / colors.length;
  return {
    background: `linear-gradient(180deg, ${colors.map((c, i) => `${c} ${i * step}% ${(i + 1) * step}%`).join(', ')})`,
  };
}

function Cells({
  colors,
  date,
  label,
  count,
  sets,
  seconds,
  review = false,
}: {
  colors: string[];
  date: string | null;
  label: string;
  count?: number;
  sets: number;
  seconds: number;
  // A friend's log not yet confirmed (needs_review): it counts nowhere, and
  // the row says so in words rather than by colour.
  review?: boolean;
}) {
  return (
    <>
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={stripeStyle(colors)} />
      <span className="w-8 shrink-0 leading-none tabular-nums">
        {date ? (
          <>
            <span className="block text-sm font-semibold text-fg">{Number(date.slice(8, 10))}</span>
            <span className="t-label mt-0.5 block text-[0.55rem] text-muted">
              {WEEKDAY.format(new Date(`${date}T00:00:00Z`))}
            </span>
          </>
        ) : null}
      </span>
      <span className="min-w-0 flex-1 truncate text-[0.8rem] text-fg">
        {label}
        {count ? <span className="ml-1.5 text-[0.7rem] text-muted">×{count}</span> : null}
      </span>
      {review ? (
        <span className="t-label shrink-0 rounded-chip border border-border px-1.5 py-0.5 text-[0.55rem] text-fg">
          {REVIEW_MARK}
        </span>
      ) : null}
      <span className="shrink-0 text-xs tabular-nums text-muted">{sets ? `${sets} sets` : ''}</span>
      <span className="w-14 shrink-0 text-right text-xs tabular-nums text-subtle">
        {seconds ? formatDuration(seconds) : ''}
      </span>
    </>
  );
}

// pr-2 plus a w-4 last column on every row, so the chevron on a folded day
// does not push its sets and time out of line with the plain rows.
const ROW = 'relative flex min-h-11 w-full items-center gap-3 py-1 pl-3 pr-2 text-left';
const SPACER = <span aria-hidden className="-ml-1 w-4 shrink-0" />;

function SessionRow({
  log,
  date,
  onSelect,
}: {
  log: WorkoutLog;
  date: string | null;
  onSelect?: (log: WorkoutLog) => void;
}) {
  const cells = (
    <Cells
      colors={sessionTagColors(log.tags, log.activity_type)}
      date={date}
      label={sessionsLabel([log])}
      sets={sessionSets(log)}
      seconds={log.total_seconds ?? 0}
      review={log.status === 'needs_review'}
    />
  );
  const row = (
    <>
      {cells}
      {SPACER}
    </>
  );
  return onSelect ? (
    <button type="button" onClick={() => onSelect(log)} className={`${ROW} transition-colors hover:bg-elevated`}>
      {row}
    </button>
  ) : (
    <div className={ROW}>{row}</div>
  );
}

const SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const short = (ymd: string) => SHORT.format(new Date(`${ymd}T00:00:00Z`));

// A planned break, as one card in the list of days. Hatched and carrying its
// kind's symbol, the two marks the calendar gives it, and no colour stripe,
// sets or time: nothing about it is training.
function HolidayRow({ holiday: h }: { holiday: Holiday }) {
  const kind = HOLIDAY_KINDS[h.kind].label;
  const label = holidayLabel(h);
  const days = holidayDays(h);
  return (
    <a href={`/app/activity?holiday=${h.id}`} className={`${ROW} holiday-hatch transition-colors hover:bg-elevated`}>
      <span className="flex w-8 shrink-0 justify-center text-subtle">
        <HolidayGlyph kind={h.kind} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1 truncate text-[0.8rem] text-fg">
        {label}
        {/* The symbol says which kind; a name and dates leave no room to. */}
        <span className="sr-only">{label === kind ? ', planned break' : `, ${kind}, planned break`}</span>
      </span>
      <span className="shrink-0 text-xs tabular-nums text-muted">
        {h.starts_on === h.ends_on ? short(h.starts_on) : `${short(h.starts_on)} – ${short(h.ends_on)}`}
      </span>
      <span className="w-14 shrink-0 text-right text-xs tabular-nums text-subtle">
        {days} {days === 1 ? 'day' : 'days'}
      </span>
      {SPACER}
    </a>
  );
}

export function DayList({
  entries,
  onSelect,
}: {
  entries: DayEntry[];
  onSelect?: (log: WorkoutLog) => void;
}) {
  return (
    <ul className="lift rounded-card border border-outline bg-surface">
      {entries.map((entry) => {
        if (entry.kind === 'holiday') {
          return (
            <li key={entry.holiday.id} className="border-b border-border-soft last:border-b-0">
              <HolidayRow holiday={entry.holiday} />
            </li>
          );
        }
        const { day } = entry;
        return (
        <li key={day.date} className="border-b border-border-soft last:border-b-0">
          {day.logs.length === 1 ? (
            <SessionRow log={day.logs[0]} date={day.date} onSelect={onSelect} />
          ) : (
            <details className="disclosure group">
              <summary
                className={`${ROW} cursor-pointer list-none outline-none transition-colors hover:bg-elevated focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-teal`}
              >
                <Cells
                  colors={day.colors}
                  date={day.date}
                  label={day.label}
                  count={day.logs.length}
                  sets={day.sets}
                  seconds={day.seconds}
                  review={day.logs.some((l) => l.status === 'needs_review')}
                />
                <span
                  aria-hidden
                  className="-ml-1 inline-flex h-5 w-4 shrink-0 items-center justify-center text-muted transition-transform duration-200 group-open:rotate-90"
                >
                  ›
                </span>
              </summary>
              <div className="border-t border-border-soft bg-elevated/40">
                {day.logs.map((log) => (
                  <SessionRow key={log.id} log={log} date={null} onSelect={onSelect} />
                ))}
              </div>
            </details>
          )}
        </li>
        );
      })}
    </ul>
  );
}
