// Directory handles are structured-cloneable in IndexedDB, not chrome.storage.
const database = new Promise((resolve, reject) => {
  const req = indexedDB.open('elrc-transcripts', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('courses', {keyPath:'path'});
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function courses(method, ...args) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('courses', method.startsWith('get') ? 'readonly' : 'readwrite');
    const request = tx.objectStore('courses')[method](...args);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
function replay(path, slot, token) {
  if (!/^\/learn\/videoreview\/[\w-]+\/?$/.test(path)) throw Error('课程地址无效');
  const [week, weekDay, realSection] = slot.split('|');
  const url = new URL(path,'https://elrc.shanghaitech.edu.cn');
  url.search = new URLSearchParams({id:'',week,realSection,weekDay,elrcTranscriptSync:token});
  return url.href;
}
