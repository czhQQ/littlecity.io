import { clearAt, startFlight, stepFlight, type FlightState } from '@/fly/flight';
import { clearPath } from '@/fly/glide';
import { flyFov } from '@/fly/lens';
import { addDrag, applyLook, newLook } from '@/fly/look';
import { createSolidMap, type SolidMap } from '@/fly/solid';
import { eyeMatchingOrbit, FLAT_FOV } from '@/render/eyecam';
import type { TownView } from '@/render/api';
import type { DressingPlan, ShapePlan } from '@/resolve/plan';

/** A touch-controlled perspective eye, sharing the builder's view and the town's collision map. */
export function createFlightControls(view: TownView) {
  let town: ShapePlan | null = null;
  let dressing: DressingPlan | null = null;
  let map: SolidMap | null = null;
  let state: FlightState | null = null;
  let transition = 0;
  let entryFov = 62;
  const look = newLook();
  const move = { strafe: 0, forward: 0, rise: 0 };
  const solid = () => map ??= createSolidMap(town!, dressing);
  const lens = () => flyFov(view.canvas.clientWidth / view.canvas.clientHeight);
  const matching = (fov: number) =>
    eyeMatchingOrbit(view.getCamera(), fov, view.canvas.clientWidth, view.canvas.clientHeight);
  function enter() {
    if (!town || state) return;
    const world = solid();
    entryFov = lens();
    let start = matching(entryFov);
    // When starting very close to a roof, narrow the entering lens until the eye can pass it.
    for (const fov of [entryFov, 50, 40, 30, 22, 16, 11, 8]) {
      entryFov = fov;
      start = matching(fov);
      if (clearAt(world, start.eye) && clearPath(world, start.eye, matching(fov * 0.5).eye)) break;
    }
    state = startFlight(world, start.eye, start.yaw, start.pitch);
    transition = 0;
    view.setEyeCamera(matching(FLAT_FOV));
  }
  function leave() {
    state = null;
    look.dx = look.dy = move.forward = move.strafe = move.rise = 0;
    view.setEyeCamera(null);
  }
  return {
    get active() { return state !== null; },
    enable(on: boolean) { if (on) enter(); else leave(); },
    town(shape: ShapePlan, next: DressingPlan | null) {
      if (town !== shape || dressing !== next) {
        town = shape;
        dressing = next;
        map = null;
      }
    },
    look(dx: number, dy: number) { if (state) addDrag(look, dx, dy); },
    move(strafe: number, forward: number, rise = 0) {
      move.strafe = strafe;
      move.forward = forward;
      move.rise = rise;
    },
    frame(seconds: number) {
      if (!state || !town) return;
      if (transition < 1) {
        transition = Math.min(1, transition + Math.min(seconds, 0.1) / 0.65);
        const eased = transition * transition * (3 - 2 * transition);
        const pose = matching(FLAT_FOV + (entryFov - FLAT_FOV) * eased);
        view.setEyeCamera(pose);
        if (transition < 1) return;
      }
      applyLook(state, look);
      stepFlight(solid(), state, move, seconds);
      entryFov += (lens() - entryFov) * (1 - Math.exp(-4 * Math.min(seconds, 0.1)));
      view.setEyeCamera({ eye: state.eye, yaw: state.yaw, pitch: state.pitch, fov: entryFov });
    },
  };
}
