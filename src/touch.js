// Multi-touch controller for mobile & tablet browsers: floating analog stick, look-drag pad,
// fire-and-track trigger, hold actions (jump/slide/plant/defuse), and quick taps.
const $ = (id) => document.getElementById(id);

export class TouchControls {
  constructor({ getGame, onPause }) {
    this.getGame = getGame;
    this.onPause = onPause;
    this.enabled = false;
    this.root = $('touch-ui');
    this.lookEl = $('tc-look');
    this.moveZone = $('tc-move-zone');
    this.joy = $('tc-joy');
    this.knob = $('tc-knob');

    this.joyId = null; this.joyOrig = [0, 0]; this.joyMax = 46;
    this.lookId = null; this.lookPrev = [0, 0]; this.lookMoved = 0;
    this.fireId = null; this.firePrev = [0, 0];
    this.adsOn = false; this.scoresOn = false;

    this._wire();
  }

  setEnabled(on) {
    this.enabled = !!on;
    document.body.classList.toggle('touch', this.enabled);
    if (this.root) this.root.style.display = this.enabled ? 'block' : 'none';
    if (!this.enabled) this.reset();
  }

  reset() {
    this.joyId = null; this.lookId = null; this.fireId = null;
    this.adsOn = false; this.scoresOn = false;
    if (this.joy) { this.joy.classList.remove('active'); this.joy.style.left = ''; this.joy.style.top = ''; }
    if (this.knob) this.knob.style.transform = 'translate(-50%, -50%)';
    document.querySelectorAll('#touch-ui .on').forEach(el => el.classList.remove('on'));
    const g = this.getGame();
    if (g) {
      g.input.moveX = 0; g.input.moveY = 0;
      g.input.mouseL = false; g.input.clickL = false;
      g.input.touchAds = false; g.input.touchScores = false;
      g.input.keys.clear();
    }
  }

  _wire() {
    const capture = (el, id) => { try { el.setPointerCapture(id); } catch { } };
    const noCtx = (el) => { if (el) el.addEventListener('contextmenu', e => e.preventDefault()); };
    noCtx(this.root);

    // Floating virtual joystick in left movement zone
    const updateStick = (cx, cy) => {
      const g = this.getGame();
      const dx = cx - this.joyOrig[0], dy = cy - this.joyOrig[1];
      const dist = Math.hypot(dx, dy);
      const scale = dist > this.joyMax ? this.joyMax / dist : 1;
      const lx = dx * scale, ly = dy * scale;
      this.knob.style.transform = `translate(calc(-50% + ${lx.toFixed(1)}px), calc(-50% + ${ly.toFixed(1)}px))`;
      if (!g) return;
      const norm = Math.min(1, dist / this.joyMax);
      if (norm < 0.12) { g.input.moveX = 0; g.input.moveY = 0; }
      else {
        const adj = (norm - 0.12) / 0.88;
        const ux = dist > 0 ? dx / dist : 0, uy = dist > 0 ? dy / dist : 0;
        g.input.moveX = ux * adj;
        g.input.moveY = -uy * adj;
      }
      g.input.lastInput = performance.now();
    };
    const endJoy = () => {
      this.joyId = null;
      this.joy.classList.remove('active');
      this.joy.style.left = ''; this.joy.style.top = '';
      this.knob.style.transform = 'translate(-50%, -50%)';
      const g = this.getGame();
      if (g) { g.input.moveX = 0; g.input.moveY = 0; }
    };
    this.moveZone.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.joyId !== null) return;
      e.preventDefault();
      capture(this.moveZone, e.pointerId);
      this.joyId = e.pointerId;
      const r = this.moveZone.getBoundingClientRect();
      const ox = Math.max(54, Math.min(r.width - 54, e.clientX - r.left));
      const oy = Math.max(54, Math.min(r.height - 54, e.clientY - r.top));
      this.joy.style.left = ox + 'px';
      this.joy.style.top = oy + 'px';
      this.joy.classList.add('active');
      this.joyOrig = [r.left + ox, r.top + oy];
      updateStick(e.clientX, e.clientY);
    });
    this.moveZone.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.joyId) { e.preventDefault(); updateStick(e.clientX, e.clientY); }
    });
    this.moveZone.addEventListener('pointerup', (e) => { if (e.pointerId === this.joyId) endJoy(); });
    this.moveZone.addEventListener('pointercancel', (e) => { if (e.pointerId === this.joyId) endJoy(); });

    // Right look swipe pad
    const lookSens = 1.65;
    this.lookEl.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.lookId !== null) return;
      e.preventDefault();
      capture(this.lookEl, e.pointerId);
      this.lookId = e.pointerId;
      this.lookPrev = [e.clientX, e.clientY];
      this.lookMoved = 0;
    });
    this.lookEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      e.preventDefault();
      const g = this.getGame();
      const dx = e.clientX - this.lookPrev[0], dy = e.clientY - this.lookPrev[1];
      this.lookPrev = [e.clientX, e.clientY];
      this.lookMoved += Math.hypot(dx, dy);
      if (g && !g.paused && !g.panelOpen) {
        g.input.dx += dx * lookSens;
        g.input.dy += dy * lookSens;
        g.input.lastInput = performance.now();
      }
    });
    const endLook = (e) => {
      if (e.pointerId !== this.lookId) return;
      const g = this.getGame();
      if (g && !g.local.alive && g.plant && this.lookMoved < 8) g.input.clickL = true; // tap to switch spectate target
      this.lookId = null;
    };
    this.lookEl.addEventListener('pointerup', endLook);
    this.lookEl.addEventListener('pointercancel', endLook);

    // Fire trigger + drag-to-aim while holding fire
    const fireEl = $('tc-fire');
    fireEl.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      capture(fireEl, e.pointerId);
      this.fireId = e.pointerId;
      this.firePrev = [e.clientX, e.clientY];
      fireEl.classList.add('on');
      const g = this.getGame();
      if (g) { g.input.mouseL = true; g.input.clickL = true; g.input.lastInput = performance.now(); }
    });
    fireEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.fireId) return;
      const g = this.getGame();
      const dx = e.clientX - this.firePrev[0], dy = e.clientY - this.firePrev[1];
      this.firePrev = [e.clientX, e.clientY];
      if (g && !g.paused && !g.panelOpen) {
        g.input.dx += dx * 1.4;
        g.input.dy += dy * 1.4;
      }
    });
    const endFire = (e) => {
      if (e.pointerId !== this.fireId) return;
      this.fireId = null;
      fireEl.classList.remove('on');
      const g = this.getGame();
      if (g) g.input.mouseL = false;
    };
    fireEl.addEventListener('pointerup', endFire);
    fireEl.addEventListener('pointercancel', endFire);

    // Hold buttons (jump, crouch/slide, plant/defuse/use)
    const bindHold = (id, code) => {
      const el = $(id); if (!el) return;
      let pid = null;
      el.addEventListener('pointerdown', (e) => {
        if (!this.enabled || pid !== null) return;
        e.preventDefault(); capture(el, e.pointerId); pid = e.pointerId; el.classList.add('on');
        const g = this.getGame();
        if (g) { g.input.keys.add(code); g.input.pressed.add(code); g.input.lastInput = performance.now(); }
      });
      const up = (e) => {
        if (e.pointerId !== pid) return;
        pid = null; el.classList.remove('on');
        const g = this.getGame();
        if (g) g.input.keys.delete(code);
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    };
    bindHold('tc-jump', 'Space');
    bindHold('tc-crouch', 'ShiftLeft');
    bindHold('tc-use', 'KeyF');

    // One-tap buttons
    const bindTap = (id, code) => {
      const el = $(id); if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        e.preventDefault(); capture(el, e.pointerId); el.classList.add('on');
        const g = this.getGame();
        if (g) { g.input.pressed.add(code); g.input.lastInput = performance.now(); }
      });
      const up = () => el.classList.remove('on');
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    };
    bindTap('tc-reload', 'KeyR');
    bindTap('tc-nade', 'KeyG');
    bindTap('tc-blink', 'KeyQ');
    bindTap('tc-knife', 'KeyV');
    bindTap('tc-drop', 'KeyX');
    bindTap('tc-buy', 'KeyB');

    // ADS toggle
    $('tc-ads').addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.adsOn = !this.adsOn;
      $('tc-ads').classList.toggle('on', this.adsOn);
      const g = this.getGame();
      if (g) g.input.touchAds = this.adsOn;
    });

    // Scoreboard toggle
    $('tc-scores').addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.scoresOn = !this.scoresOn;
      $('tc-scores').classList.toggle('on', this.scoresOn);
      const g = this.getGame();
      if (g) g.input.touchScores = this.scoresOn;
    });

    // Pause button
    $('tc-pause').addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.onPause();
    });

    // Tappable weapon slots (#slots)
    $('slots').addEventListener('pointerdown', (e) => {
      const slot = e.target.closest('.slot[data-slot-key]');
      if (!slot) return;
      const g = this.getGame();
      if (g && !g.paused) { e.preventDefault(); g.input.pressed.add(slot.dataset.slotKey); }
    });

    // Tappable minimap & bigmap
    $('minimap').addEventListener('click', () => {
      const g = this.getGame();
      if (g && !g.paused) g.minimap.toggle();
    });
    $('bigmap').addEventListener('click', (e) => {
      const g = this.getGame();
      if (g && g.minimap.open && e.target === $('bigmap')) g.minimap.toggle(false);
    });
  }

  sync(st) {
    if (!this.enabled || !st) return;
    const adsEl = $('tc-ads');
    if (this.adsOn && !st.canAds) { this.adsOn = false; }
    if (adsEl) adsEl.classList.toggle('on', this.adsOn);

    const nEl = $('tc-nade'), nNum = $('tc-nade-n');
    if (nEl && nNum) { nNum.textContent = String(st.nades); nEl.classList.toggle('off', st.nades <= 0); }

    const bEl = $('tc-blink'), bLbl = $('tc-blink-lbl');
    if (bEl && bLbl) {
      bEl.classList.toggle('active', st.blink === 'active');
      bEl.classList.toggle('off', st.blink === 'cooldown');
      bLbl.textContent = st.blink === 'active' ? 'WARP!' : st.blink === 'cooldown' ? Math.ceil(st.blinkCd) + 's' : 'BLINK';
    }

    const uEl = $('tc-use'), uLbl = $('tc-use-lbl');
    if (uEl && uLbl) {
      if (st.useLabel) { uEl.style.display = ''; uLbl.textContent = st.useLabel; }
      else uEl.style.display = 'none';
    }

    const dEl = $('tc-drop');
    if (dEl) dEl.style.display = st.carrying ? '' : 'none';

    const buyEl = $('tc-buy');
    if (buyEl) { buyEl.textContent = st.isPlant ? 'BUY' : 'LOADOUT'; buyEl.classList.toggle('highlight', !!st.buyOpenAvail); }

    const scEl = $('tc-scores');
    if (scEl) scEl.classList.toggle('on', this.scoresOn);
  }
}
