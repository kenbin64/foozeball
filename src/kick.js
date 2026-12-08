export const ROD_ANGLE_LIMIT = 1.35;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function getKickStroke(row, basePower, direction = 1) {
  const face = row.team === 'HOME' ? 1 : -1;
  const strokeDirection = face * (Math.sign(direction) || 1);
  const startAngle = row.object.rotation.z;
  const preloadedAngle = startAngle * strokeDirection < -0.12;
  const power = clamp(
    preloadedAngle ? Math.max(0.12, Math.abs(startAngle)) : basePower + Math.max(0, startAngle * strokeDirection),
    0.12,
    ROD_ANGLE_LIMIT,
  );
  const backAngle = preloadedAngle
    ? startAngle
    : clamp(startAngle - strokeDirection * power, -ROD_ANGLE_LIMIT, ROD_ANGLE_LIMIT);
  const forwardAngle = clamp(
    backAngle + strokeDirection * power * 2,
    -ROD_ANGLE_LIMIT,
    ROD_ANGLE_LIMIT,
  );
  return { face, strokeDirection, startAngle, preloadedAngle, power, backAngle, forwardAngle };
}

export function kickSweepIntersectsBall(row, ball, ballRadius, basePower = 0.5, direction = 1) {
  if (!row?.figures?.length) return false;
  const stroke = getKickStroke(row, basePower, direction);
  const dxLocal = stroke.face * 0.011;
  const dyLocal = -0.087;
  const contactRadius = ballRadius + 0.017;
  const angleSteps = 16;

  for (const figure of row.figures) {
    const lateral = figure.position.z + row.object.position.z;
    for (let step = 0; step <= angleSteps; step++) {
      const angle = stroke.backAngle + (stroke.forwardAngle - stroke.backAngle) * (step / angleSteps);
      const footX = row.object.position.x + dxLocal * Math.cos(angle) - dyLocal * Math.sin(angle);
      const footY = row.object.position.y + dxLocal * Math.sin(angle) + dyLocal * Math.cos(angle);
      const distance = Math.hypot(ball.x - footX, ball.y - footY, ball.z - lateral);
      if (distance < contactRadius) return true;
    }
  }

  return false;
}
