import { useEffect, useRef, useState } from 'react';
import muscles from '@/lib/demos3dMuscles.json';
import { DEMO_3D_BASE, demo3dStillUrl } from '@/lib/movementDemos3d';
import type { ExercisePlayer } from '@/vendor/exercise-player';

const MUSCLES: Record<string, { name: string; share: number }[]> = muscles;

/**
 * One 3D clip: drag sideways to turn it. three.js and the clip load only when
 * this mounts, and the still holds the box until the first frame is drawn, or
 * for good when WebGL or the download fails.
 */
export function MovementDemo3d({ name, clip, note }: { name: string; clip: string; note?: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const worked = MUSCLES[clip] ?? [];

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let cancelled = false;
    let player: ExercisePlayer | null = null;
    // Made here, not in JSX: dispose() kills the canvas's WebGL context, so a
    // re-run of this effect needs a fresh element.
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 h-full w-full';
    // three cannot parse the token's space-separated hsl(); the computed
    // colour comes back as rgb().
    canvas.style.color = 'var(--bm-mango)';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `${name} demonstration`);
    box.append(canvas);
    setState('loading');

    (async () => {
      try {
        const { ExercisePlayer } = await import('@/vendor/exercise-player');
        if (cancelled) return;
        player = new ExercisePlayer(canvas, {
          data: DEMO_3D_BASE,
          accent: getComputedStyle(canvas).color,
        });
        await player.load(clip, 'male', (MUSCLES[clip] ?? []).map((m) => m.share));
        if (!cancelled) setState('ready');
      } catch {
        if (!cancelled) setState('failed');
      }
    })();

    return () => {
      cancelled = true;
      player?.dispose();
      canvas.remove();
    };
  }, [clip, name]);

  return (
    <figure className="mx-auto flex max-w-[280px] flex-col gap-2">
      <div
        ref={boxRef}
        aria-busy={state === 'loading'}
        className="relative aspect-square w-full overflow-hidden rounded-control bg-bg"
      >
        {state === 'ready' ? null : (
          <img
            src={demo3dStillUrl(clip)}
            alt=""
            width={280}
            height={280}
            className="block h-full w-full object-contain"
          />
        )}
      </div>
      <figcaption className="flex flex-col gap-1 text-center t-label text-faint">
        <span>Works {worked.map((m) => m.name).join(', ')}</span>
        {note ? <span>{note}</span> : null}
        {state === 'failed' ? <span role="status">3D demo couldn’t load</span> : null}
      </figcaption>
    </figure>
  );
}
