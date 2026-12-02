// One-shot EAN reader for "Najdi regál": opens the back camera, reads the first valid EAN-13/EAN-8 in the central strip
// and stops the camera. Same decoder as the scanner (BarcodeDetector when it can read EAN, else the zxing worker).
import {validEan} from './core.js';

let worker = null, workerReady = null;
function decoder() {
  if (workerReady) return workerReady;
  workerReady = new Promise((resolve, reject) => {
    worker = new Worker(new URL('./decoder.worker.js', import.meta.url), {type: 'module'});
    const timeout = setTimeout(() => reject(Error('Čtečku se nepodařilo načíst. Zkuste stránku obnovit s internetem.')), 20000);
    worker.onmessage = ({data}) => { if (data.type === 'ready') { clearTimeout(timeout); resolve(); } else if (data.type === 'error') { clearTimeout(timeout); reject(Error(data.message)); } };
    worker.onerror = () => { clearTimeout(timeout); reject(Error('Čtečku se nepodařilo spustit.')); };
    worker.postMessage({type: 'init'});
  });
  workerReady.catch(() => { worker?.terminate(); worker = null; workerReady = null; });
  return workerReady;
}
function decodeWithWorker(image) {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({data}) => data.type === 'error' ? reject(Error(data.message)) : resolve(data.codes || []);
    worker.postMessage({image, formats: ['EAN13', 'EAN8']}, [image.data.buffer]);
  });
}
async function nativeDetector() {
  try {
    if (!('BarcodeDetector' in window)) return null;
    const formats = await window.BarcodeDetector.getSupportedFormats();
    return ['ean_13', 'ean_8'].every(f => formats.includes(f)) ? new window.BarcodeDetector({formats: ['ean_13', 'ean_8']}) : null;
  } catch { return null; }
}

// Resolves with the EAN, or null when cancelled (signal aborted). Rejects when the camera or decoder cannot start.
export async function readEan(video, {signal} = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw Error('Kamera potřebuje zabezpečenou adresu HTTPS.');
  const detector = await nativeDetector();
  if (!detector) await decoder();
  const stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1080}}});
  const stop = () => { stream.getTracks().forEach(t => t.stop()); video.srcObject = null; };
  try {
    video.srcObject = stream; await video.play();
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', {willReadFrequently: true});
    let failures = 0;
    while (!signal?.aborted) {
      const started = performance.now();
      if (video.readyState >= 2 && video.videoWidth) {
        // Central strip (84 % × 40 %), like the scanner's viewfinder.
        const w = video.videoWidth * .84, h = video.videoHeight * .4;
        canvas.width = Math.min(960, Math.round(w)); canvas.height = Math.round(h * canvas.width / w);
        ctx.drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
        try {
          const codes = detector ? (await detector.detect(canvas)).map(r => r.rawValue) : await decodeWithWorker(ctx.getImageData(0, 0, canvas.width, canvas.height));
          const ean = codes.find(validEan);
          if (ean) return ean;
          failures = 0;
        } catch (error) { if (++failures >= 3) throw Error(`Čtečka se zastavila (${error?.message || 'neznámá chyba'}).`); }
      }
      await new Promise(resolve => setTimeout(resolve, Math.max(0, 60 - (performance.now() - started))));
    }
    return null;
  } finally { stop(); }
}
