/* =========================================================
   NOCTURNE — a 16-step, 4-voice synthesizer
   Pure Web Audio API. No samples, no libraries.
   ========================================================= */

(() => {
  'use strict';

  const STEP_COUNT = 16;
  const TRACKS = ['kick', 'snare', 'hat', 'lead'];
  // A-minor pentatonic-ish scale mapped across the 16 columns for the lead line,
  // so any pattern the user draws still resolves musically.
  const LEAD_SCALE = [220.00, 246.94, 261.63, 293.66, 329.63, 349.23, 392.00, 440.00,
                       392.00, 349.23, 329.63, 293.66, 261.63, 246.94, 220.00, 196.00];

  /* ---------------- state ---------------- */
  const state = {
    pattern: {
      kick:  [1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
      snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
      hat:   [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0],
      lead:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    },
    muted: { kick:false, snare:false, hat:false, lead:false },
    bpm: 112,
    swing: 0,     // 0-60 %
    master: 70,   // 0-100
    playing: false,
    currentStep: -1,
  };

  /* ---------------- audio graph ---------------- */
  let audioCtx = null;
  let masterGain = null;
  let analyser = null;
  let noiseBuffer = null;

  function ensureAudio() {
    if (audioCtx) return;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = state.master / 100;
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    masterGain.connect(analyser);
    analyser.connect(audioCtx.destination);

    // pre-render a buffer of white noise, reused by snare/hat with different filters
    const len = audioCtx.sampleRate * 1;
    noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  function playKick(time) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.15);
    gain.gain.setValueAtTime(0.9, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.32);
    osc.connect(gain).connect(masterGain);
    osc.start(time);
    osc.stop(time + 0.34);
  }

  function playSnare(time) {
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    const band = audioCtx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1800;
    band.Q.value = 0.7;
    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.55, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
    src.connect(band).connect(gain).connect(masterGain);
    src.start(time);
    src.stop(time + 0.2);
  }

  function playHat(time) {
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    const hp = audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.28, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
    src.connect(hp).connect(gain).connect(masterGain);
    src.start(time);
    src.stop(time + 0.06);
  }

  function playLead(time, stepIndex) {
    const freq = LEAD_SCALE[stepIndex];
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, time);
    filter.frequency.exponentialRampToValueAtTime(500, time + 0.25);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.35, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.28);
    osc.connect(filter).connect(gain).connect(masterGain);
    osc.start(time);
    osc.stop(time + 0.3);
  }

  const VOICES = { kick: playKick, snare: playSnare, hat: playHat, lead: playLead };

  /* ---------------- sequencer clock (lookahead scheduler) ---------------- */
  let schedulerTimer = null;
  let nextStepTime = 0;
  let scheduleStep = 0;
  const LOOKAHEAD_MS = 25;
  const SCHEDULE_AHEAD = 0.12;

  function stepDuration() {
    return 60 / state.bpm / 4; // 16th notes
  }

  function scheduler() {
    while (nextStepTime < audioCtx.currentTime + SCHEDULE_AHEAD) {
      scheduleNotes(scheduleStep, nextStepTime);
      const swingOffset = (scheduleStep % 2 === 1) ? (stepDuration() * (state.swing / 100) * 0.5) : 0;
      const uiStep = scheduleStep;
      const uiTime = nextStepTime;
      setTimeout(() => highlightStep(uiStep), Math.max(0, (uiTime - audioCtx.currentTime) * 1000));
      nextStepTime += stepDuration() + swingOffset;
      scheduleStep = (scheduleStep + 1) % STEP_COUNT;
    }
  }

  function scheduleNotes(stepIndex, time) {
    TRACKS.forEach(track => {
      if (state.muted[track]) return;
      if (state.pattern[track][stepIndex]) {
        VOICES[track](time, stepIndex);
      }
    });
  }

  function highlightStep(stepIndex) {
    state.currentStep = stepIndex;
    document.querySelectorAll('.step').forEach(el => {
      el.classList.toggle('is-playing', Number(el.dataset.index) === stepIndex);
    });
    document.getElementById('stepReadout').textContent =
      `STEP ${String(stepIndex + 1).padStart(2, '0')} / ${STEP_COUNT}`;
  }

  function play() {
    ensureAudio();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    state.playing = true;
    scheduleStep = 0;
    nextStepTime = audioCtx.currentTime + 0.05;
    schedulerTimer = setInterval(scheduler, LOOKAHEAD_MS);
    updatePlayButton();
  }

  function stop() {
    state.playing = false;
    clearInterval(schedulerTimer);
    schedulerTimer = null;
    document.querySelectorAll('.step.is-playing').forEach(el => el.classList.remove('is-playing'));
    updatePlayButton();
  }

  function togglePlay() {
    state.playing ? stop() : play();
  }

  function updatePlayButton() {
    const btn = document.getElementById('playBtn');
    const label = document.getElementById('playLabel');
    const icon = document.getElementById('playIcon');
    btn.setAttribute('aria-pressed', String(state.playing));
    label.textContent = state.playing ? 'STOP' : 'PLAY';
    icon.innerHTML = state.playing
      ? '<rect x="6" y="5" width="4" height="14" fill="currentColor"/><rect x="14" y="5" width="4" height="14" fill="currentColor"/>'
      : '<path d="M8 5v14l11-7z" fill="currentColor"/>';
  }

  /* ---------------- oscilloscope ---------------- */
  const canvas = document.getElementById('scope');
  const ctx2d = canvas.getContext('2d');

  function drawScope() {
    requestAnimationFrame(drawScope);
    const w = canvas.width, h = canvas.height;
    ctx2d.clearRect(0, 0, w, h);

    if (!analyser) {
      ctx2d.strokeStyle = 'rgba(232,163,61,0.25)';
      ctx2d.lineWidth = 2;
      ctx2d.beginPath();
      ctx2d.moveTo(0, h / 2);
      ctx2d.lineTo(w, h / 2);
      ctx2d.stroke();
      return;
    }

    const bufferLength = analyser.fftSize;
    const dataArray = new Uint8Array(bufferLength);
    analyser.getByteTimeDomainData(dataArray);

    ctx2d.lineWidth = 2.5;
    ctx2d.strokeStyle = '#e8a33d';
    ctx2d.shadowColor = 'rgba(232,163,61,0.6)';
    ctx2d.shadowBlur = 8;
    ctx2d.beginPath();

    const sliceWidth = w / bufferLength;
    let x = 0;
    for (let i = 0; i < bufferLength; i++) {
      const v = dataArray[i] / 128.0;
      const y = (v * h) / 2;
      i === 0 ? ctx2d.moveTo(x, y) : ctx2d.lineTo(x, y);
      x += sliceWidth;
    }
    ctx2d.stroke();
    ctx2d.shadowBlur = 0;
  }

  /* ---------------- UI: sequencer grid ---------------- */
  function buildGrid() {
    TRACKS.forEach(track => {
      const row = document.querySelector(`[data-steps-for="${track}"]`);
      row.innerHTML = '';
      for (let i = 0; i < STEP_COUNT; i++) {
        const btn = document.createElement('button');
        btn.className = 'step';
        btn.type = 'button';
        btn.dataset.track = track;
        btn.dataset.index = i;
        btn.dataset.trackColor = track;
        btn.setAttribute('aria-label', `${track} step ${i + 1}`);
        if (state.pattern[track][i]) btn.classList.add('is-on');
        btn.addEventListener('click', () => {
          state.pattern[track][i] = state.pattern[track][i] ? 0 : 1;
          btn.classList.toggle('is-on');
          // quick audition of the sound so users can hear what they just placed
          if (!state.pattern[track][i]) return;
          ensureAudio();
          if (audioCtx.state === 'suspended') audioCtx.resume();
          VOICES[track](audioCtx.currentTime, i);
        });
        row.appendChild(btn);
      }
    });
  }

  function refreshGridFromState() {
    document.querySelectorAll('.step').forEach(el => {
      const on = !!state.pattern[el.dataset.track][Number(el.dataset.index)];
      el.classList.toggle('is-on', on);
    });
    document.querySelectorAll('.mute').forEach(el => {
      el.classList.toggle('is-muted', !!state.muted[el.dataset.track]);
    });
  }

  /* ---------------- UI: mute buttons ---------------- */
  function wireMutes() {
    document.querySelectorAll('.mute').forEach(btn => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.track;
        state.muted[t] = !state.muted[t];
        btn.classList.toggle('is-muted', state.muted[t]);
      });
    });
  }

  /* ---------------- UI: knobs ---------------- */
  function wireKnob(el, onChange) {
    const min = Number(el.dataset.min);
    const max = Number(el.dataset.max);
    let val = Number(el.dataset.val);

    function apply() {
      const pct = (val - min) / (max - min);
      const deg = -135 + pct * 270;
      el.querySelector('.knob__dial').style.setProperty('--rot', `${deg}deg`);
      onChange(val);
    }
    apply();

    let dragging = false;
    let startY = 0;
    let startVal = val;

    function pointerDown(e) {
      dragging = true;
      startY = (e.touches ? e.touches[0].clientY : e.clientY);
      startVal = val;
      e.preventDefault();
    }
    function pointerMove(e) {
      if (!dragging) return;
      const y = (e.touches ? e.touches[0].clientY : e.clientY);
      const delta = startY - y;
      const range = max - min;
      const newVal = Math.min(max, Math.max(min, startVal + (delta / 140) * range));
      val = Math.round(newVal / Number(el.dataset.step || 1)) * Number(el.dataset.step || 1);
      apply();
    }
    function pointerUp() { dragging = false; }

    el.addEventListener('mousedown', pointerDown);
    el.addEventListener('touchstart', pointerDown, { passive: false });
    window.addEventListener('mousemove', pointerMove);
    window.addEventListener('touchmove', pointerMove, { passive: false });
    window.addEventListener('mouseup', pointerUp);
    window.addEventListener('touchend', pointerUp);

    el.setAttribute('tabindex', '0');
    el.setAttribute('role', 'slider');
    el.addEventListener('keydown', (e) => {
      const step = Number(el.dataset.step || 1);
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { val = Math.min(max, val + step); apply(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { val = Math.max(min, val - step); apply(); }
    });
  }

  function initKnobs() {
    wireKnob(document.getElementById('knobBpm'), (v) => {
      state.bpm = v;
      document.getElementById('valBpm').textContent = v;
    });
    wireKnob(document.getElementById('knobSwing'), (v) => {
      state.swing = v;
      document.getElementById('valSwing').textContent = `${v}%`;
    });
    wireKnob(document.getElementById('knobMaster'), (v) => {
      state.master = v;
      document.getElementById('valMaster').textContent = v;
      if (masterGain) masterGain.gain.setTargetAtTime(v / 100, audioCtx.currentTime, 0.02);
    });
  }

  /* ---------------- random / clear ---------------- */
  function randomize() {
    const densities = { kick: 0.22, snare: 0.16, hat: 0.45, lead: 0.28 };
    TRACKS.forEach(t => {
      state.pattern[t] = Array.from({ length: STEP_COUNT }, () => Math.random() < densities[t] ? 1 : 0);
    });
    // anchor the kick on beat 1 so random patterns still feel grounded
    state.pattern.kick[0] = 1;
    refreshGridFromState();
  }

  function clearPattern() {
    TRACKS.forEach(t => { state.pattern[t] = Array(STEP_COUNT).fill(0); });
    refreshGridFromState();
  }

  /* ---------------- memory slots (localStorage) ---------------- */
  const STORAGE_PREFIX = 'nocturne-slot-';

  function saveSlot(n) {
    const payload = {
      pattern: state.pattern, bpm: state.bpm, swing: state.swing, master: state.master,
    };
    localStorage.setItem(STORAGE_PREFIX + n, JSON.stringify(payload));
    markSlotFilled(n);
    flashSlot(n);
  }

  function loadSlot(n) {
    const raw = localStorage.getItem(STORAGE_PREFIX + n);
    if (!raw) { saveSlot(n); return; }
    const data = JSON.parse(raw);
    state.pattern = data.pattern;
    state.bpm = data.bpm; state.swing = data.swing; state.master = data.master;
    refreshGridFromState();
    document.getElementById('knobBpm').dataset.val = data.bpm;
    document.getElementById('knobSwing').dataset.val = data.swing;
    document.getElementById('knobMaster').dataset.val = data.master;
    initKnobs(); // re-derive dial rotation + labels from restored values
    setActiveSlot(n);
  }

  function markSlotFilled(n) {
    document.querySelector(`.btn--slot[data-slot="${n}"]`).classList.add('filled');
  }
  function setActiveSlot(n) {
    document.querySelectorAll('.btn--slot').forEach(b => b.classList.toggle('active', b.dataset.slot === String(n)));
  }
  function flashSlot(n) {
    const el = document.querySelector(`.btn--slot[data-slot="${n}"]`);
    el.style.transition = 'none';
    el.style.background = 'rgba(232,163,61,0.4)';
    requestAnimationFrame(() => {
      el.style.transition = 'background .4s ease';
      el.style.background = '';
    });
  }

  let slotPressTimer = null;
  function wireSlots() {
    document.querySelectorAll('.btn--slot').forEach(btn => {
      const n = btn.dataset.slot;
      if (localStorage.getItem(STORAGE_PREFIX + n)) markSlotFilled(n);

      // short click = load (or save if empty). Long-press = save (overwrite).
      btn.addEventListener('mousedown', () => {
        slotPressTimer = setTimeout(() => saveSlot(n), 550);
      });
      btn.addEventListener('mouseup', () => {
        clearTimeout(slotPressTimer);
      });
      btn.addEventListener('click', () => {
        if (localStorage.getItem(STORAGE_PREFIX + n)) loadSlot(n);
        else saveSlot(n);
      });
    });
  }

  /* ---------------- init ---------------- */
  function init() {
    buildGrid();
    wireMutes();
    initKnobs();
    wireSlots();
    updatePlayButton();
    drawScope();

    document.getElementById('playBtn').addEventListener('click', togglePlay);
    document.getElementById('randomBtn').addEventListener('click', randomize);
    document.getElementById('clearBtn').addEventListener('click', clearPattern);

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && e.target === document.body) {
        e.preventDefault();
        togglePlay();
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
