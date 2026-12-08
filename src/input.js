const PLAYER_KEYS = {
  HOME: {
    defense: { negative: null, positive: null, tiltNegative: null, tiltPositive: null },
    offense: { negative: null, positive: null, tiltNegative: null, tiltPositive: null },
  },
  AWAY: {
    defense: { negative: 'arrowup', positive: 'arrowdown', tiltNegative: 'u', tiltPositive: 'o' },
    offense: { negative: 'arrowleft', positive: 'arrowright', tiltNegative: 'n', tiltPositive: 'm' },
  },
};

const GROUP_ROD_KEYS = {
  defense: ['w', 'd'],
  offense: ['e', 'f'],
};

const emptyGroup = () => ({ slide: 0, tilt: 0 });

export class FoosballInput {
  constructor() {
    this.keys = new Set();
    this.previousPadButtons = new Map();
    this.pointerGroups = { HOME: { defense: null, offense: null }, AWAY: { defense: null, offense: null } };
    this.onServe = null;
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

  attachPad(team, group, pad) {
    const input = { slide: 0, tilt: 0 };
    this.pointerGroups[team][group] = input;
    const update = (event) => {
      const box = pad.getBoundingClientRect();
      input.slide = Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width - 0.5) * 2));
      input.tilt = Math.max(-1, Math.min(1, -((event.clientY - box.top) / box.height - 0.5) * 2));
      pad.style.setProperty('--pad-x', `${50 + input.slide * 28}%`);
      pad.style.setProperty('--pad-y', `${50 - input.tilt * 28}%`);
    };
    pad.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      pad.setPointerCapture(event.pointerId);
      update(event);
    });
    pad.addEventListener('pointermove', (event) => {
      if (pad.hasPointerCapture(event.pointerId)) update(event);
    });
    const release = (event) => {
      if (pad.hasPointerCapture(event.pointerId)) pad.releasePointerCapture(event.pointerId);
      input.slide = 0;
      input.tilt = 0;
      pad.style.setProperty('--pad-x', '50%');
      pad.style.setProperty('--pad-y', '50%');
    };
    pad.addEventListener('pointerup', release);
    pad.addEventListener('pointercancel', release);
  }

  gamepadGroups() {
    const output = { HOME: { defense: emptyGroup(), offense: emptyGroup() }, AWAY: { defense: emptyGroup(), offense: emptyGroup() } };
    const pads = navigator.getGamepads?.() || [];
    for (let index = 0; index < Math.min(2, pads.length); index++) {
      const pad = pads[index];
      if (!pad) continue;
      const team = index === 0 ? 'HOME' : 'AWAY';
      const dead = (axis) => Math.abs(axis || 0) < 0.15 ? 0 : axis;
      output[team].defense.slide = dead(pad.axes[0]);
      output[team].defense.tilt = -dead(pad.axes[1]);
      output[team].offense.slide = dead(pad.axes[2]);
      output[team].offense.tilt = -dead(pad.axes[3]);
      if (pad.buttons[9]?.pressed && !this.previousPadButtons.get(`serve${index}`)) this.onServe?.(team, pad.axes[0] || 0, pad.axes[1] || 0);
      this.previousPadButtons.set(`serve${index}`, !!pad.buttons[9]?.pressed);
    }
    return output;
  }

  nearestPadGroup(groups) {
    return Math.abs(groups.defense.tilt) + Math.abs(groups.defense.slide)
      >= Math.abs(groups.offense.tilt) + Math.abs(groups.offense.slide) ? 'defense' : 'offense';
  }

  sample() {
    const pads = this.gamepadGroups();
    const output = { HOME: { defense: emptyGroup(), offense: emptyGroup() }, AWAY: { defense: emptyGroup(), offense: emptyGroup() } };
    const axis = (negative, positive) => (this.keys.has(positive) ? 1 : 0) - (this.keys.has(negative) ? 1 : 0);
    for (const team of ['HOME', 'AWAY']) {
      for (const group of ['defense', 'offense']) {
        const map = PLAYER_KEYS[team][group];
        const pointer = this.pointerGroups[team][group];
        output[team][group].slide = pointer?.slide || (pads[team][group].slide || axis(map.negative, map.positive));
        output[team][group].tilt = pointer?.tilt || (pads[team][group].tilt || axis(map.tiltNegative, map.tiltPositive));
      }
    }
    output.rods = {};
    output.groupRodSlide = Object.fromEntries(Object.entries(GROUP_ROD_KEYS).map(([group, [negative, positive]]) => [group, axis(negative, positive)]));
    return output;
  }
}
