import type { Position } from './checkinStore';

export interface Recording {
  stop: () => void;
  /** Resolves when the recording has been stopped. */
  result: Promise<Blob>;
}

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  try {
    // Speech stays clear at this rate, and 20 seconds fits well inside one database record.
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
    const chunks: Blob[] = [];
    const result = new Promise<Blob>((resolve) => {
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
      };
    });
    recorder.start();
    return {
      stop: () => {
        if (recorder.state !== 'inactive') recorder.stop();
      },
      result,
    };
  } catch (err) {
    stream.getTracks().forEach((track) => track.stop());
    throw err;
  }
}

/** The phone's real position, or null. A missing position never blocks a check-in. */
export function readPosition(): Promise<Position | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }
    // The geolocation timeout does not cover an unanswered permission prompt.
    const fallback = window.setTimeout(() => resolve(null), 8000);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        window.clearTimeout(fallback);
        resolve({
          lat: coords.latitude,
          lng: coords.longitude,
          accuracyMeters: coords.accuracy,
        });
      },
      () => {
        window.clearTimeout(fallback);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 60000 },
    );
  });
}

/** Browsers may stay silent until the person has touched the page. */
export function playAlertSound(): void {
  try {
    const ctx = new AudioContext();
    for (const at of [0, 0.35, 0.7]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = 880;
      osc.connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.2);
    }
    window.setTimeout(() => void ctx.close(), 1500);
  } catch {
    // The on-screen alert is still shown.
  }
}
