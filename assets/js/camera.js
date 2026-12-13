// Camera handling: every failure maps to a code the UI can explain.

const IN_APP = /MicroMessenger|Weibo|QQ\/|MQQBrowser|Douyin|aweme|BytedanceWebview|XiaoHongShu|discover\/|Instagram|FBAN|FBAV|Line\//i;

export const isInAppBrowser = (ua = navigator.userAgent) => IN_APP.test(ua);

export class CameraError extends Error {
  constructor(code, cause) {
    super(code);
    this.code = code;
    this.cause = cause;
  }
}

function codeFor(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'nodevice';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'busy';
    default:
      return 'unknown';
  }
}

export function createCamera(video, { onEnded } = {}) {
  let stream = null;

  function stop() {
    stream?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    stream = null;
    video.srcObject = null;
  }

  async function request(deviceId) {
    const size = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    const attempts = [];
    if (deviceId) attempts.push({ ...size, deviceId: { exact: deviceId } });
    attempts.push({ ...size, facingMode: 'user' }, true);

    let last;
    for (const video of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia({ video, audio: false });
      } catch (error) {
        last = error;
        // Asking again cannot fix a refusal; only constraint/device problems are retried.
        if (codeFor(error) === 'denied') break;
      }
    }
    const code = codeFor(last);
    throw new CameraError(code === 'denied' && isInAppBrowser() ? 'inapp' : code, last);
  }

  async function start(deviceId = '') {
    if (!window.isSecureContext) throw new CameraError('insecure');
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new CameraError(isInAppBrowser() ? 'inapp' : 'unsupported');
    }
    stop();
    stream = await request(deviceId);
    const [track] = stream.getVideoTracks();
    track.onended = () => onEnded?.();

    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    try {
      await video.play();
    } catch (error) {
      throw new CameraError('unknown', error);
    }
    const settings = track.getSettings?.() ?? {};
    return { deviceId: settings.deviceId ?? '', facing: settings.facingMode ?? 'user' };
  }

  async function list() {
    const devices = await navigator.mediaDevices?.enumerateDevices?.();
    return (devices ?? []).filter((d) => d.kind === 'videoinput' && d.deviceId);
  }

  return {
    start,
    stop,
    list,
    get active() {
      return stream?.getVideoTracks()[0]?.readyState === 'live';
    },
  };
}
