// The coach's readings: the athlete against their own log and plan. They sit
// above the findings, carry no citation and offer no advice of their own — see
// lib/coach/liftMemory.ts for that line.
import { Disclosure } from '@/components/ui/Disclosure';
import { InfoPopover } from '@/components/ui/InfoPopover';
import type { FollowThrough, FollowedLift } from '@/lib/coach/followThrough';
import type { TrainingGap } from '@/lib/coach/gap';
import type { NextLift, NextSession } from '@/lib/coach/nextSession';
import { formatDate } from '@/lib/format';

const card = 'rounded-card border border-outline bg-surface';
const eyebrow = 'text-[0.6rem] uppercase tracking-[0.3em] text-subtle';
const button =
  'hill-btn inline-flex min-h-11 flex-1 items-center justify-center border border-transparent bg-tappable px-3 text-sm uppercase tracking-wider text-fg hover:bg-tappable-hover disabled:opacity-40';

function LiftRow({ lift }: { lift: NextLift }) {
  return (
    <li className="border-t border-border-soft px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm font-medium text-fg">{lift.movement}</span>
        <span className="text-sm tabular-nums text-fg">{lift.target}</span>
      </div>
      {lift.last ? <p className="mt-0.5 text-xs tabular-nums text-muted">{lift.last}</p> : null}
      {lift.note ? <p className="mt-0.5 text-xs text-subtle">{lift.note}</p> : null}
    </li>
  );
}

export function NextSessionCard({ next }: { next: NextSession }) {
  return (
    <section className={card}>
      <div className="px-4 pb-3 pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className={eyebrow}>Next session</span>
          <span className="shrink-0 text-[0.6rem] uppercase tracking-wider text-muted">
            {next.startsOn ? `From ${formatDate(next.startsOn)}` : `Cycle ${next.week} of ${next.weeks}`}
          </span>
        </div>
        <div className="mt-1 font-display text-lg leading-tight text-fg">{next.label}</div>
        {next.sore ? <p className="mt-2 text-sm text-subtle">{next.sore}</p> : null}
        {next.lead.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Every lift is recent and in line with what you last did.</p>
        ) : null}
      </div>
      {next.lead.length > 0 ? (
        <ul>
          {next.lead.map((l, i) => (
            <LiftRow key={`${l.movement}-${i}`} lift={l} />
          ))}
        </ul>
      ) : null}
      {next.quiet.length > 0 ? (
        <Disclosure variant="row" title={`${next.quiet.length} more, nothing to flag`}>
          <ul>
            {next.quiet.map((l, i) => (
              <LiftRow key={`${l.movement}-${i}`} lift={l} />
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </section>
  );
}

const load = (kg: number | null) => (kg ? `${kg} kg` : 'no added weight');

function followed(l: FollowedLift): string {
  if (l.state === 'not-trained') return `Not trained since. Was ${load(l.from)}.`;
  if (l.state === 'taken') return `${load(l.from)} → ${load(l.to)}`;
  return `Still ${load(l.from)}`;
}

export function FollowThroughCard({ data }: { data: FollowThrough }) {
  const trained = data.lifts.filter((l) => l.state !== 'not-trained');
  const taken = trained.filter((l) => l.state === 'taken').length;
  return (
    <section className={card}>
      <div className="px-4 pb-3 pt-4">
        <div className="flex items-center gap-1">
          <span className={eyebrow}>Marked done · {formatDate(data.on)}</span>
          <InfoPopover label="How this is read">
            Compares the heaviest set before that finding with the heaviest since. It reads the log, not the
            button. If you only meant you had seen it, use Got it next time.
          </InfoPopover>
        </div>
        <div className="mt-1 text-sm font-medium text-fg">
          {trained.length === 0
            ? 'Not trained since, so nothing to check yet'
            : `${taken} of ${trained.length} load step${trained.length === 1 ? '' : 's'} in your log`}
        </div>
      </div>
      <ul>
        {data.lifts.map((l) => (
          <li
            key={l.movement}
            className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-border-soft px-4 py-3 text-sm"
          >
            <span className="text-fg">{l.movement}</span>
            <span className="tabular-nums text-muted">{followed(l)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export type GapAnswer = 'Away' | 'Ill' | 'Skipped';

export function GapCard({
  gap,
  busy,
  onAnswer,
}: {
  gap: TrainingGap;
  busy: boolean;
  onAnswer: (a: GapAnswer) => void;
}) {
  return (
    <section className={`${card} p-4`}>
      <span className={eyebrow}>One question</span>
      <div className="mt-1 text-sm font-medium text-fg">
        No training logged {formatDate(gap.from)} to {formatDate(gap.to)}. What happened?
      </div>
      <p className="mt-1 text-xs text-muted">
        Away or ill leaves those days out of your weekly rates. You can edit it under You, Holidays.
      </p>
      {gap.unfinished.map((u) => (
        <a
          key={u.id}
          href={`/app/session?id=${u.id}`}
          className="mt-1 flex min-h-11 items-center text-xs text-subtle underline"
        >
          {formatDate(u.logDate)} was never finished, so its {u.sets} set{u.sets === 1 ? '' : 's'} count nowhere
        </a>
      ))}
      <div className="mt-3 flex gap-2">
        {(['Away', 'Ill', 'Skipped'] as const).map((a) => (
          <button key={a} type="button" disabled={busy} onClick={() => onAnswer(a)} className={button}>
            {a}
          </button>
        ))}
      </div>
    </section>
  );
}
