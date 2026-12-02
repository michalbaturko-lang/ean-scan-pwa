let database, opened;
// Every read and write waits for the database to open (on some iPhones that takes seconds), instead of failing.
const ready = new Promise((resolve, reject) => { opened = {resolve, reject}; });
ready.catch(() => {});
const waitReady = () => Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(Error('Úložiště telefonu neodpovídá. Zavřete všechna okna aplikace a otevřete ji znovu.')), 20000))]);
const after = fn => async (...args) => { if (!database) await waitReady(); return fn(...args); };
export function openStore() {
  const opening = new Promise((resolve, reject) => {
    const request = indexedDB.open('ean-scan', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('scans', {keyPath: 'id'}).createIndex('at', 'at');
      db.createObjectStore('meta');
    };
    request.onsuccess = () => { database = request.result; resolve(); };
    request.onerror = () => reject(request.error);
  });
  opening.then(opened.resolve, opened.reject);
  return opening;
}
function saveScanNow(scan) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction('scans', 'readwrite');
    tx.objectStore('scans').add(scan);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || Error('Uložení přerušeno'));
  });
}
// Many scans in one transaction (file import). A scan whose id is already stored is skipped, not an error.
function saveScansNow(list) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction('scans', 'readwrite'), store = tx.objectStore('scans'), saved = [];
    let duplicates = 0;
    for (const scan of list) {
      const req = store.add(scan);
      req.onsuccess = () => saved.push(scan);
      req.onerror = event => { if (req.error?.name === 'ConstraintError') { event.preventDefault(); event.stopPropagation(); duplicates++; } };
    }
    tx.oncomplete = () => resolve({saved, duplicates});
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || Error('Uložení přerušeno'));
  });
}
function allScansNow() {
  return new Promise((resolve, reject) => {
    const req = database.transaction('scans').objectStore('scans').index('at').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function deviceIdentityNow() {
  return new Promise((resolve, reject) => {
    const tx = database.transaction('meta', 'readwrite');
    const store = tx.objectStore('meta');
    const req = store.get('deviceId');
    let id;
    req.onsuccess = () => { id = req.result || crypto.randomUUID(); if (!req.result) store.put(id, 'deviceId'); };
    tx.oncomplete = () => resolve(id);
    tx.onerror = () => reject(tx.error);
  });
}
function getMetaNow(key) {
  return new Promise((resolve,reject)=>{
    const req=database.transaction('meta').objectStore('meta').get(key);
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
function metaKeysNow() {
  return new Promise((resolve,reject)=>{
    const req=database.transaction('meta').objectStore('meta').getAllKeys();
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
function setMetaNow(key,value) {
  return new Promise((resolve,reject)=>{
    const tx=database.transaction('meta','readwrite');tx.objectStore('meta').put(value,key);
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error || Error('Zápis přerušen'));
  });
}

export const saveScan = after(saveScanNow), saveScans = after(saveScansNow), allScans = after(allScansNow), deviceIdentity = after(deviceIdentityNow),
  getMeta = after(getMetaNow), metaKeys = after(metaKeysNow), setMeta = after(setMetaNow);
