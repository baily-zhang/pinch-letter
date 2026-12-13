import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createHeartDetector, createPinchDetector, isHeartShape, pinchRatios, pinchScores } from '../assets/js/gestures.js';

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
