// Procedural DJ stage lighting for songs mode: sweeping spotlights, lasers,
// mirror-ball dots, beat washes and bottom equalizer bars. Drawn on the canvas
// so recordings capture the lights too.

const clamp01 = (v) => Math.min(1, Math.max(0, v));

const PALETTES = [
  ['#ff1e8e', '#00e5ff', '#ffd60a', '#a855f7'],
  ['#00f5a0', '#ff2e63', '#00d4ff', '#ffbe0b'],
  ['#ff5400', '#d946ef', '#38bdf8', '#facc15'],
  ['#ff007f', '#39ff14', '#00d9ff', '#ff9e00'],
  ['#f43f5e', '#22d3ee', '#c084fc', '#fde047'],
];

const BEAT_MS = 454.5; // ~132 BPM fallback pulse blended with real audio energy

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

/** Envelope values for one DJ show: build-up before `dropAt`, full party, smooth fade-out. */
export function djEnvelope(now, show) {
  if (!show || now < show.born || now >= show.endAt) {
    return { active: false, env: 0, drop: 0, flash: 0 };
  }
  const fadeMs = Math.min(550, Math.max(200, (show.endAt - show.dropAt) * 0.2));
  const fadeOut = clamp01((show.endAt - now) / fadeMs);
  if (now < show.dropAt) {
    const span = Math.max(1, show.dropAt - show.born);
    const build = clamp01((now - show.born) / span);
    return { active: true, env: (0.2 + 0.36 * build) * fadeOut, drop: 0, flash: 0 };
  }
  const sinceDrop = now - show.dropAt;
  const flash = Math.max(0, 1 - sinceDrop / 280) ** 2;
  return { active: true, env: fadeOut, drop: fadeOut, flash };
}

export function createDjLights() {
  let show = null;
  const dots = Array.from({ length: 24 }, (_, i) => ({
    phase: (i * 2.39996) % (Math.PI * 2),
    y: 0.1 + ((i * 37) % 72) / 100,
    speed: 0.34 + ((i * 19) % 10) * 0.045,
    size: 4.5 + ((i * 13) % 9),
    colorIndex: i % 4,
  }));

  return {
    start(now, { delay = 900, duration = 3500, tail = 800, seed = 0 } = {}) {
      show = {
        born: now,
        dropAt: now + delay,
        endAt: now + delay + Math.max(300, duration) + tail,
        palette: PALETTES[Math.abs(seed) % PALETTES.length].map(hexRgb),
      };
    },
    stop() {
      show = null;
    },
    active(now) {
      return djEnvelope(now, show).active;
    },
    draw(ctx, { now, energy = 0, bars = null, unit = 1 }) {
      const state = djEnvelope(now, show);
      if (!state.active) {
        if (show && now >= show.endAt) show = null;
        return;
      }
      const { width: W, height: H } = ctx.canvas;
      const { env, drop, flash } = state;
      const palette = show.palette;
      const elapsed = Math.max(0, now - show.dropAt);
      const beatFloat = elapsed / BEAT_MS;
      const beatIndex = Math.floor(beatFloat);
      const beatPhase = beatFloat - beatIndex;
      const beatKick = drop > 0 ? (1 - beatPhase) ** 2.4 : 0;
      const pulse = clamp01(Math.max(beatKick * 0.65 * drop, energy * 1.15 * drop));
      const t = (now - show.born) / 1000;

      ctx.save();

      // 1. Club blackout & vignette: dims a bright room into a night-club stage so neon colors stay saturated.
      const vig = ctx.createRadialGradient(W * 0.5, H * 0.48, Math.min(W, H) * 0.16, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
      vig.addColorStop(0, `rgba(14, 6, 30, ${0.26 * env})`);
      vig.addColorStop(0.6, `rgba(12, 4, 30, ${(0.48 + 0.08 * pulse) * env})`);
      vig.addColorStop(1, `rgba(6, 2, 18, ${(0.74 + 0.1 * pulse) * env})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);

      // 2. Alternating neon corner color washes on the beat (screen keeps hues rich without white clipping).
      ctx.globalCompositeOperation = 'screen';
      const leftColor = palette[beatIndex % palette.length];
      const rightColor = palette[(beatIndex + 1) % palette.length];
      const leftWash = ctx.createRadialGradient(0, H * 0.35, 0, 0, H * 0.35, Math.max(W, H) * 0.58);
      leftWash.addColorStop(0, `rgba(${leftColor}, ${(0.34 + 0.2 * pulse) * env})`);
      leftWash.addColorStop(1, `rgba(${leftColor}, 0)`);
      ctx.fillStyle = leftWash;
      ctx.fillRect(0, 0, W, H);

      const rightWash = ctx.createRadialGradient(W, H * 0.35, 0, W, H * 0.35, Math.max(W, H) * 0.58);
      rightWash.addColorStop(0, `rgba(${rightColor}, ${(0.34 + 0.2 * pulse) * env})`);
      rightWash.addColorStop(1, `rgba(${rightColor}, 0)`);
      ctx.fillStyle = rightWash;
      ctx.fillRect(0, 0, W, H);

      // 3. Four sweeping volumetric spotlights (soft outer haze + brighter inner beam, rich neon colors).
      const fixtures = [0.14, 0.38, 0.62, 0.86];
      const beamLen = Math.hypot(W, H) * 1.02;
      fixtures.forEach((fx, i) => {
        const ox = W * fx;
        const oy = -H * 0.04;
        const dir = i % 2 === 0 ? 1 : -1;
        const baseAngle = Math.PI * 0.5 + (0.5 - fx) * 0.52;
        const sweep = Math.sin(t * (2.2 + i * 0.35) + i * 1.45) * 0.5 * dir;
        const angle = baseAngle + sweep;
        const baseSpread = (0.1 + 0.04 * pulse) * (W < H ? 0.85 : 1);
        const rgb = palette[(beatIndex + i) % palette.length];
        const tipX = ox + Math.cos(angle) * beamLen;
        const tipY = oy + Math.sin(angle) * beamLen;

        for (const [mult, alphaScale] of [[1.35, 0.55], [0.75, 1.0]]) {
          const spread = baseSpread * mult;
          const grad = ctx.createLinearGradient(ox, oy, tipX, tipY);
          const alpha = (0.16 + 0.14 * pulse) * env * alphaScale;
          grad.addColorStop(0, `rgba(${rgb}, ${Math.min(0.62, alpha * 1.8)})`);
          grad.addColorStop(0.5, `rgba(${rgb}, ${alpha})`);
          grad.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          ctx.lineTo(ox + Math.cos(angle - spread) * beamLen, oy + Math.sin(angle - spread) * beamLen);
          ctx.lineTo(ox + Math.cos(angle + spread) * beamLen, oy + Math.sin(angle + spread) * beamLen);
          ctx.closePath();
          ctx.fill();
        }

        const lampR = (26 + 14 * pulse) * unit;
        const lamp = ctx.createRadialGradient(ox, 4 * unit, 0, ox, 4 * unit, lampR);
        lamp.addColorStop(0, `rgba(255,255,255, ${0.85 * env})`);
        lamp.addColorStop(0.35, `rgba(${rgb}, ${0.7 * env})`);
        lamp.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = lamp;
        ctx.beginPath();
        ctx.arc(ox, 4 * unit, lampR, 0, Math.PI * 2);
        ctx.fill();
      });

      // 4. Crisp colored laser fans from upper corners once the song drops.
      if (drop > 0) {
        ctx.lineCap = 'round';
        const origins = [
          { x: W * 0.03, y: H * 0.04, start: 0.18, span: 0.96, dir: 1 },
          { x: W * 0.97, y: H * 0.04, start: Math.PI - 0.18, span: -0.96, dir: -1 },
        ];
        origins.forEach((origin, side) => {
          const rgb = palette[(beatIndex + side * 2) % palette.length];
          const fanShift = Math.sin(t * 4.2 + side * 2.1) * 0.24;
          for (let r = 0; r < 4; r++) {
            const frac = r / 3;
            const a = origin.start + origin.span * (0.14 + frac * 0.72) + fanShift * origin.dir;
            const ex = origin.x + Math.cos(a) * beamLen;
            const ey = origin.y + Math.sin(a) * beamLen;
            const beamAlpha = (0.34 + 0.34 * pulse) * drop;
            ctx.strokeStyle = `rgba(${rgb}, ${beamAlpha * 0.65})`;
            ctx.lineWidth = (6 + 3 * pulse) * unit;
            ctx.beginPath();
            ctx.moveTo(origin.x, origin.y);
            ctx.lineTo(ex, ey);
            ctx.stroke();

            ctx.strokeStyle = `rgba(255, 255, 255, ${beamAlpha * 0.65})`;
            ctx.lineWidth = (1.3 + 0.7 * pulse) * unit;
            ctx.beginPath();
            ctx.moveTo(origin.x, origin.y);
            ctx.lineTo(ex, ey);
            ctx.stroke();
          }
        });
      }

      // 5. Disco mirror-ball light dots orbiting across the frame.
      for (const dot of dots) {
        const orbit = (t * dot.speed + dot.phase) % (Math.PI * 2);
        const x = W * (0.5 + 0.48 * Math.sin(orbit));
        const y = H * (dot.y + 0.045 * Math.cos(orbit * 2));
        const twinkle = 0.45 + 0.55 * Math.sin(t * 7 + dot.phase * 3);
        const r = dot.size * unit * (0.75 + 0.4 * pulse);
        const rgb = palette[(dot.colorIndex + beatIndex) % palette.length];
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 2.1);
        glow.addColorStop(0, `rgba(255, 255, 255, ${0.75 * twinkle * env})`);
        glow.addColorStop(0.4, `rgba(${rgb}, ${0.7 * twinkle * env})`);
        glow.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, r * 2.1, 0, Math.PI * 2);
        ctx.fill();
      }

      // 6. Bottom neon equalizer strip (normal blend so every bar stays richly colored).
      if (drop > 0) {
        ctx.globalCompositeOperation = 'source-over';
        const count = bars?.length || 20;
        const pad = W * 0.06;
        const step = (W - pad * 2) / count;
        const barW = Math.max(3 * unit, step * 0.52);
        const maxH = Math.min(H * 0.1, 72 * unit);
        for (let i = 0; i < count; i++) {
          const mirror = Math.abs((i + 0.5) / count - 0.5) * 2;
          const wave = (0.28 + 0.72 * Math.abs(Math.sin(t * 9.5 + i * 0.55))) * (1 - mirror * 0.35);
          const audioVal = bars ? bars[i] : 0;
          const level = clamp01(Math.max(audioVal * 1.15, wave * (0.35 + 0.55 * pulse)));
          const bh = Math.max(6 * unit, level * maxH) * drop;
          const bx = pad + i * step + (step - barW) * 0.5;
          const by = H - bh;
          const rgb = palette[(i + beatIndex) % palette.length];
          const nextRgb = palette[(i + beatIndex + 1) % palette.length];
          const grad = ctx.createLinearGradient(bx, H, bx, by);
          grad.addColorStop(0, `rgba(${rgb}, ${0.85 * drop})`);
          grad.addColorStop(0.75, `rgba(${nextRgb}, ${0.82 * drop})`);
          grad.addColorStop(1, `rgba(255, 255, 255, ${0.85 * drop})`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(bx, by, barW, bh + 4, barW * 0.5);
          ctx.fill();
        }
      }

      // 7. Neon beat rim glow + crisp drop flash when the track kicks in.
      ctx.globalCompositeOperation = 'screen';
      const rim = (4 + 7 * pulse) * unit;
      ctx.strokeStyle = `rgba(${palette[beatIndex % palette.length]}, ${(0.4 + 0.42 * pulse) * env})`;
      ctx.lineWidth = rim;
      ctx.strokeRect(rim * 0.5, rim * 0.5, W - rim, H - rim);

      if (flash > 0.01) {
        const burst = ctx.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.45, Math.max(W, H) * 0.72);
        burst.addColorStop(0, `rgba(255, 255, 255, ${0.32 * flash})`);
        burst.addColorStop(0.45, `rgba(${palette[0]}, ${0.34 * flash})`);
        burst.addColorStop(1, `rgba(${palette[1]}, 0)`);
        ctx.fillStyle = burst;
        ctx.fillRect(0, 0, W, H);
      }

      ctx.restore();
    },
  };
}
