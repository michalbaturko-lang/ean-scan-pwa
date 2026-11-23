let database;
export function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('ean-scan', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('scans', {keyPath: 'id'}).createIndex('at', 'at');
      db.createObjectStore('meta');
    };
    request.onsuccess = () => { database = request.result; resolve(); };
    request.onerror = () => reject(request.error);
  });
}
export function saveScan(scan) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction('scans', 'readwrite');
    tx.objectStore('scans').add(scan);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || Error('Uložení přerušeno'));
  });
}
export function allScans() {
  return new Promise((resolve, reject) => {
    const req = database.transaction('scans').objectStore('scans').index('at').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export function deviceIdentity() {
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
export function getMeta(key) {
  return new Promise((resolve,reject)=>{
    const req=database.transaction('meta').objectStore('meta').get(key);
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
export function setMeta(key,value) {
  return new Promise((resolve,reject)=>{
    const tx=database.transaction('meta','readwrite');tx.objectStore('meta').put(value,key);
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error || Error('Zápis přerušen'));
  });
}
