export function animator() {
  let grounded, distance = 0, lastX, landed = -Infinity;
  return (body, now) => {
    // Use distance travelled for the gait so boots track the terrain at different speeds.
    if (lastX !== undefined && body.grounded) distance += Math.min(8, Math.abs(body.x - lastX));
    if (grounded === false && body.grounded) landed = now;
    grounded = body.grounded;
    lastX = body.x;
    if (!grounded && body.wall) return Math.abs(body.vy) > 16 && Math.floor(now / 115) % 2 ? 10 : 9;
    if (!grounded) return body.vy < -28 ? 7 : 8;
    if (now - landed < 85) return 11;
    if (Math.abs(body.vx) > 12) return 3 + Math.floor(distance / 5) % 4;
    if (now % 3870 > 3745) return 1;
    return Math.floor(now / 720) % 2 ? 2 : 0;
  };
}
