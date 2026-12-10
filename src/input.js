const PLAYER_CONTROLLER_KEYS = {
  HOME: {
    slide: { negative: 'w', positive: 's' },
    tilt: { negative: 'a', positive: 'd' },
  },
  AWAY: {
    slide: { negative: 'arrowup', positive: 'arrowdown' },
    tilt: { negative: 'arrowleft', positive: 'arrowright' },
  },
};

const emptyController = () => ({ slide: 0, tilt: 0 });

export class FoosballInput {
  constructor() {
    this.keys = new Set();
    this.previousPadButtons = new Map();
    this.onServe = null;
    this.onKick = null;
    window.addEventListener('keydown', (event) => this.keyDown(event));
    window.addEventListener('keyup', (event) => this.keys.delete(event.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }

  isEditable(target) {
    return target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName);
  }

  keyDown(event) {
    if (this.isEditable(event.target)) return;
    const key = event.key.toLowerCase();
    this.keys.add(key);
    if (key === ' ') event.preventDefault();
  }

  gamepadControllers() {
    const output = { HOME: emptyController(), AWAY: emptyController() };
    const pads = navigator.getGamepads?.() || [];
    for (let index = 0; index < Math.min(2, pads.length); index++) {
      const pad = pads[index];
      if (!pad) continue;
      const team = index === 0 ? 'HOME' : 'AWAY';
      const dead = (axis) => Math.abs(axis || 0) < 0.15 ? 0 : axis;
      output[team].slide = dead(pad.axes[0]);
      output[team].tilt = -dead(pad.axes[1]);

      const kickPressed = !!pad.buttons[0]?.pressed;
      const kickKey = `kick${index}`;
      if (kickPressed && !this.previousPadButtons.get(kickKey)) this.onKick?.(team);
      this.previousPadButtons.set(kickKey, kickPressed);
      const servePressed = !!pad.buttons[9]?.pressed;
      if (servePressed && !this.previousPadButtons.get(`serve${index}`)) {
        this.onServe?.(team, pad.axes[0] || 0, pad.axes[1] || 0);
      }
      this.previousPadButtons.set(`serve${index}`, servePressed);
    }
    return output;
  }

  sample() {
    const controllers = this.gamepadControllers();
    const axis = (negative, positive) => (this.keys.has(positive) ? 1 : 0) - (this.keys.has(negative) ? 1 : 0);
    for (const team of ['HOME', 'AWAY']) {
      const map = PLAYER_CONTROLLER_KEYS[team];
      if (!controllers[team].slide) controllers[team].slide = axis(map.slide.negative, map.slide.positive);
      if (!controllers[team].tilt) controllers[team].tilt = axis(map.tilt.negative, map.tilt.positive);
    }
    return { controllers };
  }
}
