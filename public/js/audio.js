'use strict';

(function () {
  const MUTE_STORAGE_KEY = 'mahjong:v1:muted';
  const MASTER_LEVEL = 0.8;

  // Classic Ivory urea-resin tile acoustics
  const IVORY = Object.freeze({
    crackFreq: 3500,
    crackQ: 1.05,
    crackMs: 0.0032,
    crackGain: 0.62,
    modes: Object.freeze([
      { freq: 1430, q: 11, decay: 0.028, gain: 0.34, toneGain: 0.14 },
      { freq: 2860, q: 13, decay: 0.017, gain: 0.28, toneGain: 0.09 },
      { freq: 4690, q: 15, decay: 0.01, gain: 0.19, toneGain: 0.045 },
    ]),
    thudFreq: 245,
    thudBodyFreq: 174,
    thudDecay: 0.03,
    thudGain: 0.22,
    thudBodyGain: 0.16,
    selectCrackFreq: 4300,
    selectCrackMs: 0.0022,
    selectGain: 0.62,
    selectModes: Object.freeze([
      { freq: 2150, q: 12, decay: 0.018, gain: 0.26, toneGain: 0.1 },
      { freq: 3920, q: 14, decay: 0.011, gain: 0.2, toneGain: 0.06 },
      { freq: 5650, q: 16, decay: 0.007, gain: 0.12, toneGain: 0.025 },
    ]),
  });

  let ctx = null;
  let masterGain = null;
  let rawNoiseBuffer = null;
  let smoothNoiseBuffer = null;
  let muted = loadMuted();
  let unlockBound = false;

  function loadMuted() {
    try {
      const val = localStorage.getItem(MUTE_STORAGE_KEY);
      return val === '1' || val === 'true';
    } catch (_) {
      return false;
    }
  }

  function saveMuted(nextMuted) {
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, nextMuted ? '1' : '0');
    } catch (_) {
      // Ignore storage errors
    }
  }

  function getAudioCtor() {
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function ensureContext() {
    if (ctx) return ctx;
    const Ctor = getAudioCtor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(muted ? 0 : MASTER_LEVEL, ctx.currentTime);
      masterGain.connect(ctx.destination);
      rawNoiseBuffer = buildNoiseBuffer(ctx, 0.08, false);
      smoothNoiseBuffer = buildNoiseBuffer(ctx, 0.14, true);
      return ctx;
    } catch (_) {
      ctx = null;
      masterGain = null;
      rawNoiseBuffer = null;
      smoothNoiseBuffer = null;
      return null;
    }
  }

  function buildNoiseBuffer(audioCtx, durationSec, smoothed) {
    const length = Math.max(1, Math.floor(audioCtx.sampleRate * durationSec));
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (smoothed) {
        prev = white * 0.72 + prev * 0.28;
        data[i] = prev;
      } else {
        data[i] = white;
      }
    }
    return buffer;
  }

  function unlock() {
    try {
      const audioCtx = ensureContext();
      if (!audioCtx) return null;
      if (masterGain) {
        masterGain.gain.setValueAtTime(muted ? 0 : MASTER_LEVEL, audioCtx.currentTime);
      }
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function bindUnlockListeners() {
    if (unlockBound) return;
    unlockBound = true;
    const handler = () => {
      unlock();
      if (ctx && ctx.state === 'running') {
        window.removeEventListener('pointerdown', handler, true);
        window.removeEventListener('keydown', handler, true);
      }
    };
    window.addEventListener('pointerdown', handler, { capture: true, passive: true });
    window.addEventListener('keydown', handler, { capture: true, passive: true });
  }

  function getPlayableContext() {
    if (muted) return null;
    const audioCtx = ensureContext();
    if (!audioCtx || !masterGain) return null;
    if (audioCtx.state === 'running') return audioCtx;
    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      audioCtx.resume().catch(() => {});
    }
    return null;
  }

  function randPitch(spread) {
    return 1 + (Math.random() * 2 - 1) * spread;
  }

  function playNoiseBurst(audioCtx, startTime, { buffer, freq, q = 1, duration, gain, type = 'bandpass', attack = 0.0005 }) {
    const buf = buffer || rawNoiseBuffer;
    if (!buf) return;
    const src = audioCtx.createBufferSource();
    src.buffer = buf;

    const filter = audioCtx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(Math.min(freq, audioCtx.sampleRate * 0.45), startTime);
    if (type === 'bandpass') {
      filter.Q.setValueAtTime(q, startTime);
    }

    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gain, startTime + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.max(0.002, duration));

    src.connect(filter);
    filter.connect(env);
    env.connect(masterGain);

    src.start(startTime);
    src.stop(startTime + duration + 0.012);
  }

  function playConstantModalTone(audioCtx, startTime, freq, decay, gain) {
    // Fixed inharmonic frequency (no downward chirp) for rigid resin body ring
    const osc = audioCtx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.min(freq, audioCtx.sampleRate * 0.45), startTime);

    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gain, startTime + 0.0007);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + decay);

    osc.connect(env);
    env.connect(masterGain);

    osc.start(startTime);
    osc.stop(startTime + decay + 0.008);
  }

  function playTone(audioCtx, startTime, { wave = 'sine', freqStart, freqEnd, duration, gain, attack = 0.004, filterFreq = null }) {
    const osc = audioCtx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd !== undefined && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startTime + duration);
    }

    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gain, startTime + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    let tail = osc;
    if (filterFreq !== null) {
      const lpf = audioCtx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(filterFreq, startTime);
      tail.connect(lpf);
      tail = lpf;
    }

    tail.connect(env);
    env.connect(masterGain);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  function safePlay(fn) {
    try {
      const audioCtx = getPlayableContext();
      if (!audioCtx) return false;
      fn(audioCtx, audioCtx.currentTime);
      return true;
    } catch (_) {
      return false;
    }
  }

  function safePlayOnGesture(fn) {
    if (muted) return false;
    try {
      const audioCtx = ensureContext();
      if (!audioCtx || !masterGain) return false;
      if (audioCtx.state === 'running') {
        fn(audioCtx, audioCtx.currentTime);
        return true;
      }
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx
          .resume()
          .then(() => {
            if (!muted && audioCtx.state === 'running') {
              fn(audioCtx, audioCtx.currentTime);
            }
          })
          .catch(() => {});
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // Classic Ivory Modal Synthesis
  // -------------------------------------------------------------------------

  function synthesizeModalStrike(audioCtx, t, { crackFreq, crackQ, crackMs, crackGain, modes, volume = 1, pitchScale = 1 }) {
    // Sharp 1-4ms broadband attack crack
    playNoiseBurst(audioCtx, t, {
      buffer: rawNoiseBuffer,
      freq: crackFreq * pitchScale,
      q: crackQ,
      duration: crackMs,
      gain: crackGain * volume,
      type: 'bandpass',
      attack: 0.00035,
    });

    // Upper air-snap transient for crisp edge definition
    playNoiseBurst(audioCtx, t, {
      buffer: rawNoiseBuffer,
      freq: Math.min(7600, crackFreq * 1.48 * pitchScale),
      duration: Math.max(0.0014, crackMs * 0.72),
      gain: crackGain * 0.42 * volume,
      type: 'highpass',
      attack: 0.00025,
    });

    // Inharmonic modal body resonances (noise-excited high-Q bandpass + fixed-pitch damped partials)
    for (const m of modes) {
      const mf = m.freq * pitchScale;
      playNoiseBurst(audioCtx, t, {
        buffer: rawNoiseBuffer,
        freq: mf,
        q: m.q,
        duration: m.decay,
        gain: m.gain * volume,
        type: 'bandpass',
        attack: 0.00045,
      });
      if (m.toneGain > 0) {
        playConstantModalTone(audioCtx, t, mf, m.decay * 0.85, m.toneGain * volume);
      }
    }
  }

  function synthesizeFeltThud(audioCtx, t, volume = 1, pitchScale = 1) {
    playNoiseBurst(audioCtx, t, {
      buffer: rawNoiseBuffer,
      freq: IVORY.thudFreq * pitchScale,
      duration: IVORY.thudDecay,
      gain: IVORY.thudGain * volume,
      type: 'lowpass',
      attack: 0.0012,
    });
    playConstantModalTone(
      audioCtx,
      t,
      IVORY.thudBodyFreq * pitchScale,
      IVORY.thudDecay * 0.85,
      IVORY.thudBodyGain * volume
    );
  }

  function playIvorySelect(audioCtx, t, volume = 1) {
    const p = randPitch(0.04);
    synthesizeModalStrike(audioCtx, t, {
      crackFreq: IVORY.selectCrackFreq,
      crackQ: 1.25,
      crackMs: IVORY.selectCrackMs,
      crackGain: 0.46,
      modes: IVORY.selectModes,
      volume: IVORY.selectGain * volume,
      pitchScale: p,
    });
  }

  function playIvoryDiscard(audioCtx, t, volume = 1, pitchMult = 1) {
    const p = pitchMult * randPitch(0.045);
    synthesizeModalStrike(audioCtx, t, {
      crackFreq: IVORY.crackFreq,
      crackQ: IVORY.crackQ,
      crackMs: IVORY.crackMs,
      crackGain: IVORY.crackGain,
      modes: IVORY.modes,
      volume,
      pitchScale: p,
    });
    synthesizeFeltThud(audioCtx, t, volume, p);
  }

  // -------------------------------------------------------------------------
  // Public Sound Cues
  // -------------------------------------------------------------------------

  function tileSelect() {
    safePlay((audioCtx, t) => {
      playIvorySelect(audioCtx, t, 1);
    });
  }

  function tileDiscard() {
    safePlay((audioCtx, t) => {
      playIvoryDiscard(audioCtx, t, 1, 1);
    });
  }

  function tileDraw() {
    safePlay((audioCtx, t) => {
      const p = randPitch(0.04);
      playNoiseBurst(audioCtx, t, {
        buffer: smoothNoiseBuffer,
        freq: 3300 * p,
        q: 1.5,
        duration: 0.04,
        gain: 0.065,
        attack: 0.002,
      });
      playConstantModalTone(audioCtx, t + 0.003, 1850 * p, 0.015, 0.032);
    });
  }

  function claimPrompt() {
    safePlay((audioCtx, t) => {
      // Gentle two-note chime (E5 -> A5)
      playTone(audioCtx, t, {
        wave: 'sine',
        freqStart: 659.25,
        duration: 0.22,
        gain: 0.095,
        attack: 0.008,
        filterFreq: 2200,
      });
      playTone(audioCtx, t + 0.095, {
        wave: 'sine',
        freqStart: 880.0,
        duration: 0.3,
        gain: 0.105,
        attack: 0.008,
        filterFreq: 2400,
      });
    });
  }

  function countdownTick() {
    safePlay((audioCtx, t) => {
      playNoiseBurst(audioCtx, t, {
        buffer: rawNoiseBuffer,
        freq: 1180,
        q: 5.5,
        duration: 0.018,
        gain: 0.09,
        attack: 0.0008,
      });
      playConstantModalTone(audioCtx, t, 880, 0.016, 0.038);
    });
  }

  function callout(type) {
    if (type === 'win') {
      win();
      return;
    }
    safePlay((audioCtx, t) => {
      if (type === 'chi') {
        playIvorySelect(audioCtx, t, 0.9);
        playTone(audioCtx, t, {
          wave: 'sine',
          freqStart: 587.33,
          duration: 0.16,
          gain: 0.085,
          attack: 0.005,
          filterFreq: 2200,
        });
        playTone(audioCtx, t + 0.075, {
          wave: 'sine',
          freqStart: 739.99,
          duration: 0.22,
          gain: 0.095,
          attack: 0.005,
          filterFreq: 2400,
        });
      } else if (type === 'pong') {
        playIvoryDiscard(audioCtx, t, 0.72, 0.96);
        playTone(audioCtx, t, {
          wave: 'triangle',
          freqStart: 523.25,
          duration: 0.18,
          gain: 0.08,
          attack: 0.004,
          filterFreq: 1900,
        });
        playIvoryDiscard(audioCtx, t + 0.088, 0.84, 1.07);
        playTone(audioCtx, t + 0.088, {
          wave: 'triangle',
          freqStart: 783.99,
          duration: 0.26,
          gain: 0.09,
          attack: 0.004,
          filterFreq: 2100,
        });
      } else if (type === 'kong') {
        playTone(audioCtx, t, {
          wave: 'sine',
          freqStart: 220.0,
          duration: 0.44,
          gain: 0.1,
          attack: 0.012,
        });
        const notes = [440.0, 554.37, 659.25];
        for (let i = 0; i < notes.length; i++) {
          const at = t + i * 0.078;
          playIvoryDiscard(audioCtx, at, 0.68 + i * 0.08, 0.9 + i * 0.08);
          playTone(audioCtx, at, {
            wave: 'triangle',
            freqStart: notes[i],
            duration: 0.28 + i * 0.06,
            gain: 0.075,
            attack: 0.005,
            filterFreq: 1900,
          });
        }
      }
    });
  }

  function win() {
    safePlay((audioCtx, t) => {
      const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
      playTone(audioCtx, t, {
        wave: 'sine',
        freqStart: 261.63,
        duration: 0.85,
        gain: 0.085,
        attack: 0.02,
      });
      for (let i = 0; i < notes.length; i++) {
        const at = t + i * 0.065;
        playTone(audioCtx, at, {
          wave: i === notes.length - 1 ? 'triangle' : 'sine',
          freqStart: notes[i],
          duration: 0.62 + i * 0.05,
          gain: i === notes.length - 1 ? 0.09 : 0.07,
          attack: 0.01,
          filterFreq: 2800,
        });
      }
    });
  }

  function drawRound() {
    safePlay((audioCtx, t) => {
      playTone(audioCtx, t, {
        wave: 'sine',
        freqStart: 329.63,
        duration: 0.34,
        gain: 0.085,
        attack: 0.015,
        filterFreq: 1100,
      });
      playTone(audioCtx, t + 0.19, {
        wave: 'sine',
        freqStart: 261.63,
        duration: 0.48,
        gain: 0.085,
        attack: 0.018,
        filterFreq: 950,
      });
    });
  }

  function gameStart() {
    safePlay((audioCtx, t) => {
      // 1. Brief tile-shuffle cascade on felt (6 staggered ivory resin clacks)
      const shuffleOffsets = [0.0, 0.055, 0.115, 0.17, 0.235, 0.295];
      for (let i = 0; i < shuffleOffsets.length; i++) {
        const at = t + shuffleOffsets[i];
        const vol = 0.26 + (i % 2) * 0.08 + i * 0.025;
        const pitch = 0.92 + ((i * 37) % 19) * 0.011;
        playIvorySelect(audioCtx, at, vol);
        if (i % 2 === 1) {
          synthesizeFeltThud(audioCtx, at + 0.004, 0.24, pitch);
        }
      }

      // 2. Warm resonant brass/pentatonic start chord (D4 -> A4 -> D5 -> F#5)
      const chord = [
        { freq: 293.66, at: 0.22, dur: 0.95, gain: 0.075, wave: 'triangle', filter: 1200 },
        { freq: 440.0,  at: 0.28, dur: 0.88, gain: 0.07,  wave: 'sine',     filter: 1800 },
        { freq: 587.33, at: 0.34, dur: 0.86, gain: 0.085, wave: 'triangle', filter: 2200 },
        { freq: 739.99, at: 0.42, dur: 0.82, gain: 0.06,  wave: 'sine',     filter: 2600 },
      ];
      for (const n of chord) {
        playTone(audioCtx, t + n.at, {
          wave: n.wave,
          freqStart: n.freq,
          duration: n.dur,
          gain: n.gain,
          attack: 0.022,
          filterFreq: n.filter,
        });
      }

      // 3. Rhythmic 4-tap dealer deal cadence synced to the tile cascade
      const dealOffsets = [0.38, 0.49, 0.6, 0.72];
      for (let i = 0; i < dealOffsets.length; i++) {
        playIvoryDiscard(audioCtx, t + dealOffsets[i], 0.38 + i * 0.06, 0.94 + i * 0.045);
      }
    });
  }

  function bonusDraw(count = 1) {
    safePlay((audioCtx, t) => {
      const n = Math.min(4, Math.max(1, Number(count) || 1));
      // Light ivory clack per bonus tile set aside + sparkling botanical rising chime
      const notes = [880.0, 1174.66, 1318.51, 1567.98]; // A5 -> D6 -> E6 -> G6
      for (let i = 0; i < n; i++) {
        const at = t + i * 0.14;
        playIvorySelect(audioCtx, at, 0.72);
        playTone(audioCtx, at + 0.01, {
          wave: 'sine',
          freqStart: notes[i],
          duration: 0.34,
          gain: 0.085,
          attack: 0.006,
          filterFreq: 3200,
        });
      }
      // Gentle higher sparkle confirming replacement draw
      const sparkAt = t + n * 0.14 + 0.06;
      playTone(audioCtx, sparkAt, {
        wave: 'triangle',
        freqStart: 1318.51,
        duration: 0.32,
        gain: 0.06,
        attack: 0.008,
        filterFreq: 2800,
      });
      // Soft replacement-tile tap synced to the redraw pulse
      playIvorySelect(audioCtx, t + 0.42, 0.56);
    });
  }

  function isMuted() {
    return muted;
  }

  function setMuted(nextMuted, playUnmuteCue = false) {
    muted = Boolean(nextMuted);
    saveMuted(muted);
    if (ctx && masterGain) {
      try {
        masterGain.gain.setValueAtTime(muted ? 0 : MASTER_LEVEL, ctx.currentTime);
      } catch (_) {
        // Ignore
      }
    }
    if (!muted && playUnmuteCue) {
      safePlayOnGesture((audioCtx, t) => {
        playIvorySelect(audioCtx, t, 0.9);
      });
    }
    return muted;
  }

  function toggleMute() {
    return setMuted(!muted, true);
  }

  bindUnlockListeners();

  window.MahjongAudio = Object.freeze({
    unlock,
    isMuted,
    setMuted,
    toggleMute,
    tileSelect,
    tileDiscard,
    tileDraw,
    claimPrompt,
    countdownTick,
    callout,
    win,
    drawRound,
    gameStart,
    bonusDraw,
  });
})();
