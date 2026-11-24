import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
const ready = prepareZXingModule({ overrides: { locateFile: path => path.endsWith('.wasm') ? wasmUrl : path }, fireImmediately: true });
self.onmessage = async ({data}) => {
  try {
    await ready;
    if (data.type === 'init') { self.postMessage({type: 'ready'}); return; }
    const results = await readBarcodes(data.image, {formats: data.formats || ['EAN13', 'EAN8', 'QRCode'], tryHarder: false, maxNumberOfSymbols: 1});
    self.postMessage({type: 'result', codes: results.filter(r => r.isValid).map(r => r.text)});
  } catch (error) { self.postMessage({type: 'error', message: error.message}); }
};
