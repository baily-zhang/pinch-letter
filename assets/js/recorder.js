// S saves a still, R records the stage (with chimes, your clips and AI voice;
// browsers do not allow capturing the system speech voice).

const TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');

async function deliver(blob, extension) {
  const name = `pinch-letter-${stamp()}.${extension}`;
  const file = new File([blob], name, { type: blob.type });
  // Phones: the share sheet can save to Photos, which a download cannot.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

export function createRecorder(canvas, getAudioStream) {
  let recorder = null;

  return {
    get recording() {
      return recorder !== null;
    },
    get supported() {
      return Boolean(window.MediaRecorder && canvas.captureStream);
    },
    snapshot() {
      return new Promise((resolve) =>
        canvas.toBlob(async (blob) => {
          if (blob) await deliver(blob, 'png');
          resolve(Boolean(blob));
        }, 'image/png'),
      );
    },
    start() {
      const stream = canvas.captureStream(30);
      getAudioStream()?.getAudioTracks().forEach((track) => stream.addTrack(track.clone()));
      const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      const chunks = [];
      recorder = new MediaRecorder(stream, { ...(mimeType && { mimeType }), videoBitsPerSecond: 8_000_000 });
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = recorder.mimeType || mimeType || 'video/webm';
        recorder = null;
        deliver(new Blob(chunks, { type }), type.includes('mp4') ? 'mp4' : 'webm');
      };
      recorder.start(1000);
    },
    stop() {
      if (recorder?.state === 'recording') recorder.stop();
    },
  };
}
