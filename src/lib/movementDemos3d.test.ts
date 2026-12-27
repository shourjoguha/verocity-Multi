import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import muscles from '@/lib/demos3dMuscles.json';
import { getMovementDemo3d, MOVEMENT_DEMOS_3D } from '@/lib/movementDemos3d';
import { readClip } from '@/vendor/exercise-player/asset';

const dir = fileURLToPath(new URL('../../public/demos3d', import.meta.url));
const clips = [...new Set(Object.values(MOVEMENT_DEMOS_3D).map((d) => d.clip))];

describe('getMovementDemo3d', () => {
  it('ignores case and surrounding whitespace', () => {
    expect(getMovementDemo3d('  THRUSTER ')).toEqual({ clip: 'barbell-thruster', exact: true });
  });

  it('returns null for movements without a clip', () => {
    for (const name of ['Rope Climb', 'Walkout to Push-up', 'Pull-to-Stand', 'Zercher Carry', '']) {
      expect(getMovementDemo3d(name), name).toBeNull();
    }
  });

  it('marks stand-ins as close, not exact', () => {
    expect(getMovementDemo3d('Air Squat')?.exact).toBe(true);
    expect(getMovementDemo3d('Handstand Push-up')?.exact).toBe(false);
    expect(getMovementDemo3d('Overhead Squat')?.exact).toBe(false);
  });
});

describe('demo files', () => {
  it.each(clips)('%s ships everything its clip loads', (clip) => {
    const file = readFileSync(`${dir}/clips/${clip}-male.bin`);
    const { header: h } = readClip(new Uint8Array(file).buffer);
    const gear = [h.prop, h.stationary, ...(h.pieces ?? []).map(([n]) => n), ...(h.rigid ?? [])];
    const needs = [`rigs/${h.rig}`, ...gear.filter(Boolean).map((n) => `equipment/${n}`)];
    for (const path of needs.flatMap((n) => [`${n}.bin`, `${n}.json`])) {
      expect(existsSync(`${dir}/${path}`), path).toBe(true);
    }
    expect(existsSync(`${dir}/stills/${clip}.webp`)).toBe(true);
    // One strength per muscle group; the clip's first group is the bare body.
    expect(muscles[clip as keyof typeof muscles]).toHaveLength(h.counts.length - 1);
  });

  it('ships no clip that nothing maps to', () => {
    expect(readdirSync(`${dir}/clips`).sort()).toEqual(clips.map((c) => `${c}-male.bin`).sort());
  });

  it('carries both MIT notices', () => {
    const text = readFileSync(`${dir}/LICENSE.txt`, 'utf8');
    expect(text).toContain('Mustafa Cihat Aykaş');
    expect(text).toContain('devteamdrew');
  });
});
