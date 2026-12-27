// Local, transient targets in viewer coordinates. Angles are relative to the animated pose.
export function createAttention() {
  let x = 0, y = 0, age = Infinity, quiet = 0, side = 1, yaw = 0, pitch = 0;
  function reset() {
    age = Infinity;
    quiet = yaw = pitch = x = y = 0;
  }
  return {
    reset,
    notice(nx: number, ny: number) {
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
      x = Math.min(1, Math.max(-1, nx));
      y = Math.min(1, Math.max(-1, ny));
      age = quiet = 0;
    },
    step(dt: number, available: boolean) {
      if (!available) reset();
      const delta = Math.max(0, Math.min(dt, .05));
      let tx = 0, ty = 0;
      let state = available ? "rest" : "blocked";
      if (available && age < 2) {
        age += delta;
        if (age >= .18) {
          state = "orient";
          tx = .18 * x;
          ty = .085 * y;
        }
      } else if (available) {
        quiet += delta;
        if (quiet > 10 && quiet < 13) {
          state = "observe";
          const ease = Math.sin((quiet - 10) * Math.PI / 3) ** 2;
          tx = .105 * side * ease;
          ty = .03 * ease;
        }
        if (quiet >= 18) { quiet = 0; side *= -1; }
      }
      const k = 1 - Math.exp(-delta * 5);
      yaw += (tx - yaw) * k;
      pitch += (ty - pitch) * k;
      if (Math.abs(yaw) < .0001) yaw = 0;
      if (Math.abs(pitch) < .0001) pitch = 0;
      return {state, yaw, pitch};
    },
  };
}
