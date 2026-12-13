// MediaPipe wrappers. Models and WASM are served from /vendor: no CDN, no uploads.
import { FilesetResolver, HandLandmarker, FaceDetector } from '../../vendor/mediapipe/vision_bundle.mjs';

const asset = (path) => new URL(`../../vendor/${path}`, import.meta.url).href;

let fileset = null;
const resolve = () => (fileset ??= FilesetResolver.forVisionTasks(asset('mediapipe/wasm')));

async function create(Task, model, options) {
  const files = await resolve();
  const build = (delegate) =>
    Task.createFromOptions(files, {
      baseOptions: { modelAssetPath: asset(`models/${model}`), delegate },
      runningMode: 'VIDEO',
      ...options,
    });
  try {
    return await build('GPU');
  } catch (error) {
    console.warn('GPU delegate unavailable, using CPU', error);
    return build('CPU');
  }
}

export async function createHandTracker() {
  const landmarker = await create(HandLandmarker, 'hand_landmarker.task', {
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  return {
    /**
     * Returns [{side, points, world}] for a raw (unmirrored) camera frame.
     * Verified with real footage: the label already names the person's own hand,
     * so it is used as is.
     */
    detect(video, now) {
      const result = landmarker.detectForVideo(video, now);
      return (result.landmarks ?? []).map((points, i) => ({
        side: result.handednesses?.[i]?.[0]?.categoryName === 'Left' ? 'left' : 'right',
        points,
        world: result.worldLandmarks?.[i],
      }));
    },
  };
}

export async function createFaceTracker() {
  const detector = await create(FaceDetector, 'blaze_face_short_range.tflite', {
    minDetectionConfidence: 0.5,
  });
  return {
    /** Keypoints: right eye, left eye, nose, mouth, right ear, left ear. */
    detect(video, now) {
      const faces = detector.detectForVideo(video, now).detections ?? [];
      return faces[0]?.keypoints?.length >= 6 ? faces[0].keypoints : null;
    },
  };
}
