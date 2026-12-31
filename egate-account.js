// Loaded only by the extension popup and service worker. IndexedDB can clone
// non-extractable keys. This protects against plaintext storage, not profile access.
const egateVault = (() => {
  async function record(method, ...args) {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('shanghaitech-egate', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('credentials');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => resolve(open.result);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('credentials', method === 'get' ? 'readonly' : 'readwrite');
        const request = tx.objectStore('credentials')[method](...args, 'account');
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }

  return {
    async save(username, password) {
      if (!username.trim() || !password) throw Error('请填写账号和密码');
      const key = await crypto.subtle.generateKey({name:'AES-GCM', length:256}, false, ['encrypt','decrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const bytes = new TextEncoder().encode(JSON.stringify({username, password}));
      const data = await crypto.subtle.encrypt({name:'AES-GCM', iv}, key, bytes);
      await record('put', {id:crypto.randomUUID(), key, iv, data});
    },
    async id() {
      return (await record('get'))?.id;
    },
    async read(id) {
      const row = await record('get');
      if (!id || row?.id !== id) return false;
      const bytes = await crypto.subtle.decrypt({name:'AES-GCM', iv:row.iv}, row.key, row.data);
      return JSON.parse(new TextDecoder().decode(bytes));
    },
    clear: () => record('delete')
  };
})();
