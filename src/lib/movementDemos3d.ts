// Movement -> 3D clip mapping, the live demo source. Same key as
// movementDemos.ts: the lowercased movement name. Clips are from
// github.com/cihataykas/talktofit-3d-exercises (MIT), played by the vendored
// player in src/vendor/exercise-player.
//
// Only the clips named here are shipped. After adding one, run
//   node scripts/demos3d/sync.mjs <checkout of that repo>
// which copies its files into public/demos3d, renders its still and rewrites
// demos3dMuscles.json.

/**
 * REVERT SWITCH. 'gif' puts the Gym Visual GIFs back everywhere: their files
 * (public/demos) and mapping (movementDemos.ts) are kept, just not referenced.
 * Before flipping it, read the media terms: the dataset's licence grants no
 * rights to the GIFs, and DEMO_ATTRIBUTION is not rendered anywhere.
 */
export const DEMO_SOURCE: '3d' | 'gif' = '3d';

export interface MovementDemo3d {
  /** Clip id: public/demos3d/clips/<clip>-male.bin and stills/<clip>.webp. */
  clip: string;
  /** true = the clip depicts this movement directly; false = a close variation. */
  exact: boolean;
}

export const DEMO_3D_BASE = '/demos3d';

export const demo3dStillUrl = (clip: string): string => `${DEMO_3D_BASE}/stills/${clip}.webp`;

// Absence means no demo (render placeholder).
export const MOVEMENT_DEMOS_3D: Record<string, MovementDemo3d> = {
  'air squat': { clip: 'bodyweight-squat', exact: true },
  'alternating lunge': { clip: 'forward-lunge', exact: false },
  'back squat': { clip: 'barbell-squat', exact: true },
  'banded pull-up': { clip: 'band-assisted-pull-up', exact: true },
  'bench press': { clip: 'barbell-bench-press', exact: true },
  'bike': { clip: 'assault-bike', exact: true },
  'box jump': { clip: 'box-jump', exact: true },
  'box step-up': { clip: 'bodyweight-step-up', exact: true },
  'burpee': { clip: 'burpee', exact: true },
  'burpee box jump-over': { clip: 'burpee', exact: false },
  'burpee box step-over': { clip: 'burpee', exact: false },
  'burpee broad jump': { clip: 'burpee', exact: false },
  'chest-to-bar pull-up': { clip: 'pull-ups', exact: false },
  'clean': { clip: 'hang-clean', exact: false },
  'clean and jerk': { clip: 'barbell-clean-and-jerk', exact: true },
  'deadlift': { clip: 'barbell-deadlift', exact: true },
  'devil press': { clip: 'devil-press', exact: true },
  'double-under': { clip: 'jump-rope', exact: false },
  'dumbbell box step-up': { clip: 'dumbbell-step-up-high', exact: true },
  'dumbbell farmers carry': { clip: 'dumbbell-farmer-carry', exact: true },
  'dumbbell hang power clean': { clip: 'hang-power-clean', exact: false },
  'dumbbell hang snatch': { clip: 'single-arm-dumbbell-snatch', exact: false },
  'dumbbell push press': { clip: 'dumbbell-push-press', exact: true },
  'dumbbell-facing burpee': { clip: 'burpee', exact: false },
  'foot-assisted pull-up': { clip: 'foot-assisted-pull-up', exact: true },
  'foot-assisted ring dip': { clip: 'parallel-bar-dips', exact: false },
  'front squat': { clip: 'front-squat', exact: true },
  'hand-elevated push-up': { clip: 'incline-push-up', exact: true },
  'hand-release push-up': { clip: 'push-up', exact: false },
  'handstand push-up': { clip: 'pike-push-up', exact: false },
  'hang power snatch': { clip: 'hang-snatch', exact: false },
  'hanging knee raise': { clip: 'hanging-knee-raises', exact: true },
  'jumping pull-up': { clip: 'pull-ups', exact: false },
  'knee push-up': { clip: 'bodyweight-knee-push-ups', exact: true },
  'low-hang squat snatch': { clip: 'hang-snatch', exact: false },
  'lunge': { clip: 'forward-lunge', exact: true },
  'muscle-up': { clip: 'muscle-up', exact: true },
  'overhead squat': { clip: 'dumbbell-overhead-squat', exact: false },
  'pike push-up': { clip: 'pike-push-up', exact: true },
  'power clean': { clip: 'power-clean-no-overhead-press', exact: true },
  'power snatch': { clip: 'barbell-power-snatch', exact: true },
  'pull-up': { clip: 'pull-ups', exact: true },
  'push jerk': { clip: 'push-jerk', exact: true },
  'push press': { clip: 'dumbbell-push-press', exact: false },
  'push-up': { clip: 'push-up', exact: true },
  'ring row': { clip: 'suspension-row', exact: false },
  'row': { clip: 'steady-state-rowing-machine', exact: true },
  'run': { clip: 'treadmill-run', exact: true },
  'sandbag lunge': { clip: 'walking-lunge', exact: false },
  'shoulder press': { clip: 'barbell-overhead-press', exact: true },
  'single-under': { clip: 'jump-rope', exact: true },
  'sit-up': { clip: 'sit-up', exact: true },
  'ski erg': { clip: 'ski-erg', exact: true },
  'sled pull': { clip: 'sled-pull', exact: true },
  'sled push': { clip: 'sled-push-pull', exact: true },
  'squat clean': { clip: 'hang-clean', exact: false },
  'thruster': { clip: 'barbell-thruster', exact: true },
  'toes-to-bar': { clip: 'toes-to-bar', exact: true },
  'v-up': { clip: 'v-up', exact: true },
  'wall ball': { clip: 'wall-ball', exact: true },
};

/** Resolve a movement name to its 3D demo, or null when none is mapped. */
export function getMovementDemo3d(name: string): MovementDemo3d | null {
  return MOVEMENT_DEMOS_3D[name.trim().toLowerCase()] ?? null;
}
