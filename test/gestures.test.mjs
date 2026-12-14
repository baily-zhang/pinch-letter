import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createHeartDetector, createPinchDetector, createPinchGuard, isHeartShape, pinchRatios, pinchScores } from '../assets/js/gestures.js';

const TIPS = [8, 12, 16, 20];
const point = (x, y, z = 0) => ({ x, y, z });

/**
 * A hand with palm length 1, so distances are ratios. `near` maps a finger (0-3)
 * to how far its tip is from the thumb tip; the other fingers are far away.
 */
function hand(near = {}) {
  const points = Array.from({ length: 21 }, () => point(0, 0));
  points[9] = point(0, -1);
  points[4] = point(1, -0.5);
  TIPS.forEach((tip, finger) => {
    points[tip] = finger in near ? point(1 + near[finger], -0.5) : point(-0.5 * finger, -2.5);
  });
  return points;
}

const open = hand();
const pinch = (finger, ratio = 0.2) => hand({ [finger]: ratio });

/** Feeds frames at the given times and returns what `update` answered. */
const run = (detector, frames) => frames.map(([points, now]) => detector.update(points, now));

describe('pinch scores', () => {
  test('ratios are relative to the palm, so hand size does not matter', () => {
    const big = pinch(1, 0.3).map((p) => point(p.x * 7, p.y * 7, p.z * 7));
    assert.ok(Math.abs(pinchRatios(big)[1] - 0.3) < 1e-9);
    assert.ok(pinchRatios(Array(21).fill(point(0, 0))).every(Number.isFinite));
  });

  test('without world points only the image plane counts', () => {
    const points = pinch(0, 0);
    points[8] = point(points[4].x, points[4].y, 5);
    assert.equal(pinchScores(points)[0], 0);
    assert.equal(pinchScores(points, null)[0], 0);
  });

  test('world points blend in depth and rule out mere overlap', () => {
    assert.ok(Math.abs(pinchScores(pinch(0, 0.2), pinch(0, 0.4))[0] - 0.26) < 1e-9);
    assert.equal(pinchScores(pinch(0, 0), pinch(0, 0.8))[0], Infinity);
  });
});

describe('pinch detector', () => {
  test('an open hand never fires', () => {
    assert.deepEqual(run(createPinchDetector(), [[open, 0], [open, 33], [open, 66]]), [-1, -1, -1]);
  });

  test('every finger fires once, on the second frame', () => {
    for (let finger = 0; finger < 4; finger++) {
      const detector = createPinchDetector();
      const answers = run(detector, [[pinch(finger), 0], [pinch(finger), 33], [pinch(finger), 66], [pinch(finger), 900]]);
      assert.deepEqual(answers, [-1, finger, -1, -1]);
      assert.equal(detector.held, finger);
    }
  });

  test('tolerates one dropped frame, but not two', () => {
    const once = [[pinch(0), 0], [open, 33], [pinch(0), 66]];
    assert.deepEqual(run(createPinchDetector(), once), [-1, -1, 0]);
    const twice = [[pinch(0), 0], [open, 33], [open, 66], [pinch(0), 99]];
    assert.deepEqual(run(createPinchDetector(), twice), [-1, -1, -1, -1]);
  });

  test('a single frame on each of two fingers does not fire', () => {
    assert.deepEqual(run(createPinchDetector(), [[pinch(0), 0], [pinch(1), 33]]), [-1, -1]);
  });

  test('only the closest finger counts', () => {
    const both = hand({ 0: 0.3, 2: 0.1 });
    assert.deepEqual(run(createPinchDetector(), [[both, 0], [both, 33]]), [-1, 2]);
  });

  test('passes world points through, so overlapping fingers do not fire', () => {
    const detector = createPinchDetector();
    assert.equal(detector.update(pinch(0, 0), 0, pinch(0, 0.8)), -1);
    assert.equal(detector.update(pinch(0, 0), 33, pinch(0, 0.8)), -1);
    assert.equal(detector.update(pinch(0), 66, pinch(0)), -1);
    assert.equal(detector.update(pinch(0), 99, pinch(0)), 0);
  });

  test('hysteresis: half open neither starts a pinch nor ends one', () => {
    const half = pinch(0, 0.5);
    assert.deepEqual(run(createPinchDetector(), [[half, 0], [half, 33]]), [-1, -1]);

    const detector = createPinchDetector();
    run(detector, [[pinch(0), 0], [pinch(0), 33]]);
    run(detector, [[half, 500], [half, 533], [half, 566]]);
    assert.equal(detector.held, 0);
    assert.deepEqual(run(detector, [[pinch(0), 600], [pinch(0), 633]]), [-1, -1]);
  });

  test('releases only after two consecutive open frames', () => {
    const wide = pinch(0, 0.6);
    const detector = createPinchDetector();
    run(detector, [[pinch(0), 0], [pinch(0), 33]]);
    run(detector, [[wide, 500], [pinch(0), 533], [wide, 566]]);
    assert.equal(detector.held, 0);
    run(detector, [[wide, 600]]);
    assert.equal(detector.held, -1);
    assert.deepEqual(run(detector, [[pinch(0), 633], [pinch(0), 666]]), [-1, 0]);
  });

  test('moving straight to another finger releases at once', () => {
    const detector = createPinchDetector();
    run(detector, [[pinch(0), 0], [pinch(0), 33]]);
    assert.deepEqual(run(detector, [[pinch(1), 500], [pinch(1), 533]]), [-1, 1]);
  });

  test('a held pinch blocks the other fingers', () => {
    const detector = createPinchDetector();
    run(detector, [[pinch(0), 0], [pinch(0), 33]]);
    const both = hand({ 0: 0.4, 1: 0.1 });
    assert.deepEqual(run(detector, [[both, 500], [both, 533], [both, 566]]), [-1, -1, -1]);
  });

  test('cooldown delays a quick second pinch until it has passed', () => {
    const detector = createPinchDetector({ cooldownMs: 250 });
    assert.deepEqual(run(detector, [[pinch(0), 0], [pinch(0), 33]]), [-1, 0]);
    const second = [[pinch(1), 66], [pinch(1), 99], [pinch(1), 282], [pinch(1), 283], [pinch(1), 316]];
    assert.deepEqual(run(detector, second), [-1, -1, -1, 1, -1]);
  });

  test('reset forgets the held finger and history but not the cooldown', () => {
    const detector = createPinchDetector({ cooldownMs: 250 });
    run(detector, [[pinch(0), 0], [pinch(0), 33]]);
    detector.reset();
    assert.equal(detector.held, -1);
    assert.deepEqual(run(detector, [[pinch(0), 66], [pinch(0), 99], [pinch(0), 300]]), [-1, -1, 0]);
  });
});

/** Two hands, palm length 1, index tips above (smaller y) thumb tips. */
function heartHands({ indexGap = 0.2, thumbGap = 0.2, height = 1 } = {}) {
  const make = (side) => {
    const points = Array.from({ length: 21 }, () => point(side * 2, 0));
    points[9] = point(side * 2, -1);
    points[8] = point((side * indexGap) / 2, -2);
    points[4] = point((side * thumbGap) / 2, -2 + height);
    return points;
  };
  return [make(-1), make(1)];
}

describe('two-hand heart shape', () => {
  test('index tips and thumb tips touching, index on top', () => {
    assert.equal(isHeartShape(...heartHands()), true);
    const scaled = heartHands().map((h) => h.map((p) => point(p.x * 120 + 300, p.y * 120 + 500)));
    assert.equal(isHeartShape(...scaled), true);
  });

  test('rejects open gaps, flat hands and an upside-down heart', () => {
    assert.equal(isHeartShape(...heartHands({ indexGap: 0.8 })), false);
    assert.equal(isHeartShape(...heartHands({ thumbGap: 0.8 })), false);
    assert.equal(isHeartShape(...heartHands({ height: 0.3 })), false);
    assert.equal(isHeartShape(...heartHands({ height: -1 })), false);
  });
});

describe('heart detector', () => {
  test('fires once, only after the shape is held', () => {
    const detect = createHeartDetector({ holdMs: 350 });
    assert.equal(detect(true, 0), false);
    assert.equal(detect(true, 349), false);
    assert.equal(detect(true, 350), true);
    assert.equal(detect(true, 400), false);
    assert.equal(detect(true, 9000), false);
  });

  test('breaking the shape restarts the hold', () => {
    const detect = createHeartDetector({ holdMs: 350 });
    detect(true, 0);
    detect(false, 200);
    assert.equal(detect(true, 300), false);
    assert.equal(detect(true, 600), false);
    assert.equal(detect(true, 650), true);
  });

  test('waits for the cooldown before firing again', () => {
    const detect = createHeartDetector({ holdMs: 350, cooldownMs: 4000 });
    detect(true, 0);
    assert.equal(detect(true, 350), true);
    detect(false, 500);
    detect(true, 1000);
    assert.equal(detect(true, 2000), false);
    assert.equal(detect(true, 4349), false);
    assert.equal(detect(true, 4350), true);
  });
});

// ---- "6 7" seesaw ---------------------------------------------------------

async function swings(heightsAt, ms = 3000) {
  const { createSeesawDetector } = await import('../assets/js/gestures.js');
  const detector = createSeesawDetector();
  let fired = 0;
  for (let t = 0; t < ms; t += 33) fired += detector.update(heightsAt(t), t) ? 1 : 0;
  return fired;
}
const wave = (t, amp, hz = 1.6) => amp * Math.sin((2 * Math.PI * hz * t) / 1000);

test('seesaw: opposite hands fire once, even when one sits higher', async () => {
  assert.equal(await swings((t) => [5 + wave(t, 0.6), 5 - wave(t, 0.6)]), 1);
  assert.equal(await swings((t) => [3 + wave(t, 0.6), 6 - wave(t, 0.6)]), 1);
});

test('seesaw: ignores matched, one-handed, tiny, slow and missing movement', async () => {
  assert.equal(await swings((t) => [5 + wave(t, 0.8), 5 + wave(t, 0.8)]), 0);
  assert.equal(await swings((t) => [5 + wave(t, 1.4), 5]), 0);
  assert.equal(await swings((t) => [5 + wave(t, 0.1), 5 - wave(t, 0.1)]), 0);
  assert.equal(await swings((t) => [5 + wave(t, 0.8, 0.2), 5 - wave(t, 0.8, 0.2)], 8000), 0);
  assert.equal(await swings(() => null), 0);
});

test('seesaw: one hand moving does not put pinches on hold', async () => {
  const { createSeesawDetector } = await import('../assets/js/gestures.js');
  const detector = createSeesawDetector();
  let held = 0;
  for (let t = 0; t < 3000; t += 33) {
    detector.update([5 + wave(t, 1.4), 5], t);
    held += detector.counting(t) ? 1 : 0;
  }
  assert.equal(held, 0);
});

// ---- staying quiet --------------------------------------------------------

test('steady gate: a resting hand passes, a hand being lowered does not', async () => {
  const { createSteadyGate } = await import('../assets/js/gestures.js');
  const gate = createSteadyGate();
  const at = (y) => Array.from({ length: 21 }, (_, i) => ({ x: 100, y: i === 9 ? y - 100 : y }));
  for (let t = 0; t < 500; t += 33) assert.equal(gate.update(at(400 + (t % 66) / 10), t), true);
  let passed = 0;
  for (let t = 533; t < 900; t += 33) passed += gate.update(at(400 + (t - 500) * 1.2), t) ? 1 : 0;
  assert.ok(passed <= 3);
});

test('steady gate: moving sideways does not swallow a pinch, raising the hand does', async () => {
  const { createSteadyGate } = await import('../assets/js/gestures.js');
  const hand = (x, y) => Array.from({ length: 21 }, (_, i) => ({ x, y: i === 9 ? y - 100 : y }));
  const sideways = createSteadyGate();
  for (let t = 0; t < 500; t += 33) assert.equal(sideways.update(hand(100 + t * 1.2, 400), t), true);
  const up = createSteadyGate();
  let passed = 0;
  for (let t = 0; t < 500; t += 33) passed += up.update(hand(100, 900 - t * 1.2), t) ? 1 : 0;
  assert.ok(passed <= 3);
  const slowly = createSteadyGate();
  for (let t = 0; t < 500; t += 33) assert.equal(slowly.update(hand(100, 900 - t * 0.1), t), true);
});

test('fingertips outside the picture do not count', async () => {
  const { tipsInFrame } = await import('../assets/js/gestures.js');
  const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  assert.equal(tipsInFrame(points), true);
  points[8] = { x: 0.5, y: 1.02 };
  assert.equal(tipsInFrame(points), false);
});

test('seesaw: keeping on swinging makes one sound, a new round makes another', async () => {
  const swinging = (t) => [5 + wave(t, 0.6), 5 - wave(t, 0.6)];
  assert.equal(await swings(swinging, 10000), 1);
  assert.equal(await swings((t) => (t > 4000 && t < 6000 ? [5, 5] : swinging(t)), 9000), 2);
});

test('a hand sitting on the emoji is recognised as part of the picture', async () => {
  const { mostlyInside } = await import('../assets/js/sticker.js');
  const box = { left: 0.4, right: 0.6, top: 0.2, bottom: 0.8 };
  const at = (x) => Array.from({ length: 21 }, () => ({ x, y: 0.5 }));
  assert.equal(mostlyInside(at(0.5), box), true);
  assert.equal(mostlyInside(at(0.9), box), false);
});

test('seesaw: after it is recognised, each palm gives a beat at the top, in turn', async () => {
  const { createSeesawDetector } = await import('../assets/js/gestures.js');
  const detector = createSeesawDetector();
  const beats = [];
  for (let t = 0; t < 6000; t += 33) {
    // Seesaw for three seconds, then lower both hands together.
    const low = t < 3000 ? 0 : (t - 3000) / 250;
    const swing = t < 3000 ? wave(t, 0.7) : 0;
    detector.update([5 + swing + low, 5 - swing + low], t);
    if (detector.beat !== null) beats.push([t, detector.beat]);
  }
  assert.ok(beats.length >= 4, `beats: ${beats.length}`);
  beats.forEach(([, side], i) => i && assert.notEqual(side, beats[i - 1][1]));
  assert.ok(beats.at(-1)[0] < 3400, 'silent while the hands come down');
});

test('a heart still forming already counts for hiding the words', () => {
  const nearly = heartHands({ indexGap: 0.9, thumbGap: 0.9 });
  assert.equal(isHeartShape(...nearly), false);
  assert.equal(isHeartShape(...nearly, { gap: 1.2, lift: 0.2 }), true);
  assert.equal(isHeartShape(...heartHands({ indexGap: 3, thumbGap: 3 }), { gap: 1.2, lift: 0.2 }), false);
});

test('emoji yellow: an overexposed screen still counts, skin does not', async () => {
  const { isEmojiYellow } = await import('../assets/js/sticker.js');
  assert.equal(isEmojiYellow(255, 200, 60), true);
  // Washed out by the camera: paler, and green can pass red.
  assert.equal(isEmojiYellow(255, 255, 90), false);
  assert.equal(isEmojiYellow(255, 255, 90, true), true);
  assert.equal(isEmojiYellow(245, 255, 140, true), true);
  assert.equal(isEmojiYellow(224, 172, 140), false);
  assert.equal(isEmojiYellow(240, 190, 150, true), false);
});

test('the share of a hand that sits on emoji yellow', async () => {
  const { yellowShare } = await import('../assets/js/sticker.js');
  // Two pixels: yellow on the left, skin on the right.
  const image = { width: 2, height: 1, data: [255, 200, 60, 255, 224, 172, 140, 255] };
  const at = (x, n) => Array.from({ length: n }, () => ({ x, y: 0 }));
  assert.equal(yellowShare([...at(0, 1), ...at(0.6, 3)], image), 0.25);
});

test('pinch guard: not from a hand that just appeared, nor from a closed one', () => {
  const guard = createPinchGuard();
  guard.see(0);
  assert.equal(guard.refuses(pinch(1), 1, 100), 'new');
  guard.see(400);
  assert.equal(guard.refuses(pinch(1), 1, 400), '');
  const fist = pinch(1);
  for (const tip of [8, 16, 20]) fist[tip] = fist[4];
  assert.equal(guard.refuses(fist, 1, 400), 'closed');
  guard.reset();
  guard.see(500);
  assert.equal(guard.refuses(pinch(1), 1, 600), 'new');
});
