// js/gamepad.js: game controllers (Xbox, PlayStation, Switch Pro and others the browser reports through the Gamepad API).
// Left stick or D-pad steers (analog: a half push is a gentler turn, like the touch stick), right stick sideways = yaw,
// RT / A = cannon, LT / X = missile, RB / LB = throttle up / down, Start = pause (in the hangar: sortie).
// In the pause menu and on the results screen: stick or D-pad moves, A presses, B or Start resumes.
// The browser has no events for buttons, so main.js calls poll() once per frame.

import { stickToAxes, axesToInput } from './touch.js';

// the "standard" layout; names on PlayStation: A = Cross, B = Circle, X = Square, LB/RB = L1/R1, LT/RT = L2/R2
export const BTN = { A: 0, B: 1, X: 2, LB: 4, RB: 5, LT: 6, RT: 7, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const DEAD = 0.18;          // sticks never rest exactly at 0
const TRIGGER = 0.3;        // how far a trigger has to be pulled to count as pressed
const NAV_ON = 0.6, NAV_OFF = 0.35;   // a stick push counts as one menu step, and again only after coming back

const isDown = b => !!b && (b.pressed === true || b.value > TRIGGER);
const num = v => (Number.isFinite(v) ? v : 0);

export class Gamepads {
  constructor(read = () => (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [])) {
    this.read = read;
    this.index = -1;          // the controller in use: the last one somebody touched
    this.down = new Set();    // buttons held now
    this.edge = new Set();    // buttons that went down this frame
    this.ignore = new Set();  // held buttons that don't count until they are let go (they just pressed a menu button)
    this.held = new Map();    // every controller's held buttons last frame, to see which one is being used
    this.axes = [];
    this.standard = true;
    this.nav = 0;             // a menu step this frame: -1 back, 1 forward, 0 none
    this.side = false;        // ... and it was sideways (moves a slider instead)
    this.navHeld = false;
    this.lost = false;        // true for the one frame after the controller in use went away
  }
  get active() { return this.index >= 0; }

  poll() {
    this.edge.clear(); this.nav = 0; this.lost = false;
    let pads = [];
    try { pads = [...(this.read() || [])].filter(p => p && p.connected !== false); } catch {}   // (blocked by the page's permissions)
    const was = new Set(this.down);
    let switched = false;
    for (const p of pads) {
      const now = new Set();
      p.buttons.forEach((b, i) => { if (isDown(b)) now.add(i); });
      const before = this.held.get(p.index) || new Set();
      const pressed = [...now].some(i => !before.has(i));
      this.held.set(p.index, now);
      // Some keyboards and headsets also show up as "controllers", with axes stuck at -1. So an unknown layout only
      // counts after a button press; a standard one also wakes up with its stick.
      const pushed = p.mapping === 'standard' && Math.hypot(num(p.axes[0]), num(p.axes[1])) > 0.5;
      if (p.index !== this.index && (pressed || (pushed && !this.active))) { this.index = p.index; switched = true; }
    }
    for (const i of [...this.held.keys()]) if (!pads.some(p => p.index === i)) this.held.delete(i);

    const pad = pads.find(p => p.index === this.index);
    if (!pad) {
      this.lost = this.active;
      this.index = -1; this.down = new Set(); this.ignore.clear(); this.axes = []; this.navHeld = false;
      return;
    }
    this.standard = pad.mapping === 'standard';
    this.axes = [...pad.axes].map(num);
    this.down = new Set(this.held.get(pad.index));
    for (const i of this.down) if (switched || !was.has(i)) this.edge.add(i);
    for (const i of [...this.ignore]) if (!this.down.has(i)) this.ignore.delete(i);

    // menu steps: up / left = back, down / right = forward
    const [x = 0, y = 0] = this.axes;
    const s = Math.abs(x) > Math.abs(y) ? x : y;
    if (this.navHeld) { if (Math.abs(s) < NAV_OFF) this.navHeld = false; }
    else if (Math.abs(s) > NAV_ON) { this.navHeld = true; this.nav = Math.sign(s); this.side = s === x; }
    if (this.hit(BTN.UP) || this.hit(BTN.LEFT)) { this.nav = -1; this.side = this.hit(BTN.LEFT); }
    if (this.hit(BTN.DOWN) || this.hit(BTN.RIGHT)) { this.nav = 1; this.side = this.hit(BTN.RIGHT); }
  }

  hit(b) { return this.edge.has(b); }                                  // went down this frame
  on(b) { return this.down.has(b) && !this.ignore.has(b); }            // held
  swallow() { for (const b of this.down) this.ignore.add(b); }         // the A that pressed "Fly again" must not also fire

  // the same input fields as the keyboard and the touch stick (0..1)
  input(invertY = false) {
    if (!this.active) return {};
    const a = stickToAxes(this.axes[0] || 0, this.axes[1] || 0, 1, DEAD);
    if (this.on(BTN.LEFT)) a.x = -1;
    if (this.on(BTN.RIGHT)) a.x = 1;
    if (this.on(BTN.UP)) a.y = 1;
    if (this.on(BTN.DOWN)) a.y = -1;
    const yaw = this.standard ? stickToAxes(this.axes[2] || 0, 0, 1, DEAD).x : 0;   // (elsewhere axis 2 can be a trigger)
    return {
      ...axesToInput(a, invertY),
      yawLeft: Math.max(0, -yaw), yawRight: Math.max(0, yaw),
      throttleUp: this.on(BTN.RB), throttleDown: this.on(BTN.LB),
      fire: this.on(BTN.RT) || this.on(BTN.A), missile: this.on(BTN.LT) || this.on(BTN.X),
    };
  }
}
