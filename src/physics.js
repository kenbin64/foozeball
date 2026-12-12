export const TABLE = Object.freeze({
  length: 1.4224,
  width: 0.762,
  height: 0.9144,
  fieldLength: 1.2065,
  fieldWidth: 0.6858,
  fieldY: 0.81,
  ballRadius: 0.017,
  goalWidth: 0.21,
  goalHeight: 0.075,
  wallTop: 0.9144,
});

const L = TABLE.fieldLength;
const W = TABLE.fieldWidth;
const MAX_BALL_SPEED = 4.8;
const MIN_ROLLING_SPEED = 0.08;
const ROLLING_RECOVERY_ACCELERATION = 0.35;
const SURFACES = Object.freeze({
  turf: Object.freeze({ rollingDeceleration: 0.035, bounce: 0.40, spinDecay: 1.10 }),
  ramp: Object.freeze({ rollingDeceleration: 0.05, bounce: 0.36, spinDecay: 1.55 }),
});
const ROWS = [
  { id: 'HOME_GOALIE', team: 'HOME', group: 'defense', count: 1, x: -0.45 * L, rodType: 'goalie' },
  { id: 'HOME_DEFENSE', team: 'HOME', group: 'defense', count: 2, x: -0.325 * L, rodType: 'defense' },
  { id: 'AWAY_ATTACK', team: 'AWAY', group: 'offense', count: 3, x: -0.19 * L, rodType: 'attack' },
  { id: 'HOME_MIDFIELD', team: 'HOME', group: 'offense', count: 5, x: -0.065 * L, rodType: 'midfield' },
  { id: 'AWAY_MIDFIELD', team: 'AWAY', group: 'offense', count: 5, x: 0.065 * L, rodType: 'midfield' },
  { id: 'HOME_ATTACK', team: 'HOME', group: 'offense', count: 3, x: 0.19 * L, rodType: 'attack' },
  { id: 'AWAY_DEFENSE', team: 'AWAY', group: 'defense', count: 2, x: 0.325 * L, rodType: 'defense' },
  { id: 'AWAY_GOALIE', team: 'AWAY', group: 'defense', count: 1, x: 0.45 * L, rodType: 'goalie' },
];

export const ROD_LAYOUT = ROWS;

export function protectGoalieShot(vx, team, rodType) {
  if (rodType !== 'goalie') return vx;
  const ownGoalDirection = team === 'HOME' ? -1 : 1;
  return vx * ownGoalDirection > 0
    ? -ownGoalDirection * Math.max(0.45, Math.abs(vx) * 0.45)
    : vx;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function cornerRampHeight(x, z) {
  const xDepth = Math.abs(x) - (L / 2 - 0.115);
  const zDepth = Math.abs(z) - (W / 2 - 0.115);
  if (xDepth <= 0 || zDepth <= 0) return 0;
  return 0.021 * clamp(Math.min(xDepth / 0.115, zDepth / 0.115), 0, 1);
}

function limitBallSpeed(velocity) {
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed > MAX_BALL_SPEED) {
    const scale = MAX_BALL_SPEED / speed;
    velocity.x *= scale;
    velocity.z *= scale;
  }
}

function hasFiniteBallState(position, velocity, spinY) {
  return [position.x, position.y, position.z, velocity.x, velocity.y, velocity.z, spinY].every(Number.isFinite);
}

function applyRollingFriction(velocity, deceleration, dt) {
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed <= MIN_ROLLING_SPEED) return;
  const remainingSpeed = Math.max(MIN_ROLLING_SPEED, speed - deceleration * dt);
  const ratio = remainingSpeed / speed;
  velocity.x *= ratio;
  velocity.z *= ratio;
}

function preservePlayableRoll(velocity, previousDirection, dt) {
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed > MIN_ROLLING_SPEED) {
    previousDirection.x = velocity.x / speed;
    previousDirection.z = velocity.z / speed;
  }
  if (speed >= MIN_ROLLING_SPEED) return;

  const rollingSpeed = Math.min(MIN_ROLLING_SPEED, speed + ROLLING_RECOVERY_ACCELERATION * dt);
  velocity.x = previousDirection.x * rollingSpeed;
  velocity.z = previousDirection.z * rollingSpeed;
}

export class FoosballPhysics {
  constructor() {
    this.position = { x: 0, y: TABLE.fieldY + TABLE.ballRadius, z: 0 };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.lastRollDirection = { x: 1, z: 0 };
    this.spinY = 0;
    this.state = 'serve';
    this.touchedSinceServe = false;
    this.servePortSide = 0;
    this.slowTime = 0;
    this.lastHit = '';
  }

  reset(position = { x: 0, z: 0 }, state = 'serve') {
    this.position = { x: position.x, y: position.y ?? TABLE.fieldY + TABLE.ballRadius, z: position.z };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.lastRollDirection = { x: 1, z: 0 };
    this.spinY = 0;
    this.state = state;
    this.touchedSinceServe = false;
    this.servePortSide = 0;
    this.slowTime = 0;
    this.lastHit = '';
  }

  launch(vx, vz, spin = 0, servePortSide = 0) {
    this.velocity = { x: vx, y: 0.05, z: vz };
    const speed = Math.hypot(vx, vz);
    if (speed > 1e-5) this.lastRollDirection = { x: vx / speed, z: vz / speed };
    this.spinY = clamp(spin, -22, 22);
    this.servePortSide = servePortSide;
    this.state = 'live';
    this.slowTime = 0;
  }

  startPractice(position, velocity, spin = 0) {
    this.reset(position, 'live');
    this.velocity = { ...velocity };
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed > 1e-5) this.lastRollDirection = { x: velocity.x / speed, z: velocity.z / speed };
    this.spinY = spin;
    this.touchedSinceServe = true;
  }

  score(team, callbacks) {
    this.state = 'goal';
    callbacks.onGoal?.(team);
  }

  step(dt, rows, callbacks = {}) {
    if (this.state !== 'live') return;
    const { position: p, velocity: v } = this;
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!hasFiniteBallState(p, v, this.spinY)) {
      this.state = 'off-table';
      callbacks.onOffTable?.();
      return;
    }
    const radius = TABLE.ballRadius;
    const halfL = TABLE.fieldLength / 2;
    const halfW = TABLE.fieldWidth / 2;

    // Gravity, rolling resistance, and a bounded Magnus-style curve from side spin.
    v.y -= 9.81 * dt;
    const curve = clamp(this.spinY * 0.0018, -0.075, 0.075);
    v.z += curve * v.x * dt;
    v.x -= curve * v.z * dt;
    v.x *= Math.exp(-0.018 * dt);
    v.z *= Math.exp(-0.018 * dt);
    if (!hasFiniteBallState(p, v, this.spinY)) {
      this.state = 'off-table';
      callbacks.onOffTable?.();
      return;
    }

    limitBallSpeed(v);
    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;
    if (!hasFiniteBallState(p, v, this.spinY)) {
      this.state = 'off-table';
      callbacks.onOffTable?.();
      return;
    }

    // The four small return ramps lift the ball at the corners and send it back in.
    const ramp = cornerRampHeight(p.x, p.z);
    const floor = TABLE.fieldY + ramp;
    if (p.y < floor + radius) {
      p.y = floor + radius;
      const surface = ramp > 0 ? SURFACES.ramp : SURFACES.turf;
      if (Math.abs(v.y) > 0.20) {
        v.y = Math.abs(v.y) * surface.bounce;
        callbacks.onImpact?.('floor', Math.abs(v.y));
      } else {
        v.y = 0;
      }
      applyRollingFriction(v, surface.rollingDeceleration, dt);
      this.spinY *= Math.exp(-surface.spinDecay * dt);
      if (ramp > 0 && Math.hypot(v.x, v.z) > MIN_ROLLING_SPEED) {
        v.x -= Math.sign(p.x) * 0.7 * ramp * dt;
        v.z -= Math.sign(p.z) * 0.7 * ramp * dt;
      }
    }

    // Long side walls. They stay white and solid in the render; the service port is
    // only active before the ball is released.
    const wallSide = Math.sign(p.z);
    const servingThroughPort = this.servePortSide === wallSide
      && v.z * wallSide < 0
      && Math.abs(p.x) <= 0.004
      && Math.abs(p.y - (TABLE.fieldY + radius)) <= 0.004;
    if (Math.abs(p.z) > halfW - radius && p.y - radius <= TABLE.wallTop) {
      if (!servingThroughPort) {
        p.z = wallSide * (halfW - radius);
        if (v.z * wallSide > 0) {
          v.z *= -0.82;
          v.x *= 0.985;
          callbacks.onImpact?.('wall', Math.abs(v.z));
        }
      }
    }
    if (this.servePortSide && Math.abs(p.z) <= halfW - radius) this.servePortSide = 0;

    // Goal openings are 210 mm wide. A direct serve is returned into play until a
    // foosman has made first contact, as requested for this game's scoring rule.
    const opening = Math.abs(p.z) < TABLE.goalWidth / 2 - radius * 0.15
      && p.y < TABLE.fieldY + TABLE.goalHeight - radius;
    if (p.x > halfL - radius && p.y - radius <= TABLE.wallTop) {
      if (opening) {
        if (!this.touchedSinceServe) {
          p.x = halfL - radius - 0.001;
          v.x = -Math.max(0.55, Math.abs(v.x) * 0.48);
          callbacks.onImpact?.('no-score', Math.abs(v.x));
        } else if (p.x >= halfL + radius) {
          this.score('HOME', callbacks);
          return;
        }
      } else {
        p.x = halfL - radius;
        if (v.x > 0) {
          v.x *= -0.82;
          v.z *= 0.985;
          callbacks.onImpact?.('wall', Math.abs(v.x));
        }
      }
    }
    if (p.x < -halfL + radius && p.y - radius <= TABLE.wallTop) {
      if (opening) {
        if (!this.touchedSinceServe) {
          p.x = -halfL + radius + 0.001;
          v.x = Math.max(0.55, Math.abs(v.x) * 0.48);
          callbacks.onImpact?.('no-score', Math.abs(v.x));
        } else if (p.x <= -halfL - radius) {
          this.score('AWAY', callbacks);
          return;
        }
      } else {
        p.x = -halfL + radius;
        if (v.x < 0) {
          v.x *= -0.68;
          v.z *= 0.985;
          callbacks.onImpact?.('wall', Math.abs(v.x));
        }
      }
    }

    // Approximate rigid contacts at each figure's lower striking foot. Rotation
    // and lateral rod travel contribute only the momentum they actually carry.
    let ballControlled = false;
    for (const row of rows) {
      if (!row.object || row.object.visible === false) continue;
      const theta = row.object.rotation.z;
      const omega = row.angularVelocity || 0;
      const face = row.team === 'HOME' ? 1 : -1;
      const figures = row.figures || [];
      for (const figure of figures) {
        const lateral = figure.position.z + row.object.position.z;
        const dxLocal = face * 0.011;
        const dyLocal = -0.087;
        const footX = row.object.position.x + dxLocal * Math.cos(theta) - dyLocal * Math.sin(theta);
        const footY = row.object.position.y + dxLocal * Math.sin(theta) + dyLocal * Math.cos(theta);
        const dx = p.x - footX;
        const dy = p.y - footY;
        const dz = p.z - lateral;
        const distance = Math.hypot(dx, dy, dz);
        const contactRadius = radius + 0.014;
        if (distance >= contactRadius || p.y > TABLE.fieldY + 0.125) continue;
        const nx = distance > 1e-6 ? dx / distance : face;
        const ny = distance > 1e-6 ? dy / distance : 0.2;
        const nz = distance > 1e-6 ? dz / distance : 0;
        // A rod rotates around its lateral axis. Its foot's tangential velocity
        // drives the shot; the restitution resolves the ball/figure contact.
        const footVx = -omega * dyLocal * Math.cos(theta);
        const footVy = omega * dxLocal * Math.cos(theta);
        const footVz = row.slideVelocity || 0;
        const relative = (v.x - footVx) * nx + (v.y - footVy) * ny + (v.z - footVz) * nz;
        const controlledCushion = row.controlHold && row.kickTimer <= 0 && Math.abs(omega) < 4;
        ballControlled ||= controlledCushion;
        p.x = footX + nx * (contactRadius + 0.0003);
        p.y = footY + ny * (contactRadius + 0.0003);
        p.z = lateral + nz * (contactRadius + 0.0003);
        if (relative < 0) {
          let impulse = -relative;
          if (controlledCushion) {
            const tangentX = (v.x - footVx) - nx * relative;
            const tangentY = (v.y - footVy) - ny * relative;
            const tangentZ = (v.z - footVz) - nz * relative;
            v.x = footVx + tangentX * 0.18;
            v.y = footVy + tangentY * 0.18;
            v.z = footVz + tangentZ * 0.18;
          } else {
            impulse = -(1 + 0.53) * relative;
            v.x += nx * impulse;
            v.y += ny * impulse;
            v.z += nz * impulse;
          }
          v.x = protectGoalieShot(v.x, row.team, row.rodType);
          this.spinY = clamp(this.spinY + (v.z - footVx * 0.15) * 1.9, -22, 22);
          // A straight-line strike deliberately sheds lateral velocity and
          // side spin at first contact; regular hard/soft swings keep their English.
          if (row.kickMode === 'straight') {
            v.z *= 0.18;
            this.spinY *= 0.16;
            row.kickMode = '';
          }
          this.touchedSinceServe = true;
          this.lastHit = row.id;
          callbacks.onImpact?.('man', impulse);
          callbacks.onContact?.(row);
        }
      }
    }

    if (!hasFiniteBallState(p, v, this.spinY)) {
      this.state = 'off-table';
      callbacks.onOffTable?.();
      return;
    }
    const restingOnSurface = p.y <= floor + radius + 0.003 && Math.abs(v.y) < 0.12;
    if (restingOnSurface && !ballControlled) preservePlayableRoll(v, this.lastRollDirection, dt);
    else if (restingOnSurface) {
      const horizontalSpeed = Math.hypot(v.x, v.z);
      if (horizontalSpeed > MIN_ROLLING_SPEED) {
        this.lastRollDirection.x = v.x / horizontalSpeed;
        this.lastRollDirection.z = v.z / horizontalSpeed;
      } else if (ballControlled) {
        v.x = 0;
        v.z = 0;
      }
    } else {
      const horizontalSpeed = Math.hypot(v.x, v.z);
      if (horizontalSpeed > 1e-5) {
        this.lastRollDirection.x = v.x / horizontalSpeed;
        this.lastRollDirection.z = v.z / horizontalSpeed;
      }
    }
    limitBallSpeed(v);

    if (p.y > TABLE.wallTop + 0.07
      || Math.abs(p.z) > halfW + radius * 2
      || Math.abs(p.x) > halfL + radius * 2) {
      this.state = 'off-table';
      callbacks.onOffTable?.();
      return;
    }

    if (Math.abs(v.x) + Math.abs(v.z) < 0.065 && Math.abs(v.y) < 0.04) {
      this.slowTime += dt;
      if (this.slowTime > 5) {
        this.state = 'dead';
        callbacks.onDeadBall?.(this.lastHit);
      }
    } else {
      this.slowTime = 0;
    }
  }
}
