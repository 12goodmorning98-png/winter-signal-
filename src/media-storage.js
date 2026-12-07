function openMediaDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('winter-signal', 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('album')) db.createObjectStore('album');
      if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio');
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
}

export async function localMedia(storeName, key, next) {
  const db = await openMediaDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const writing = next !== undefined;
      const transaction = db.transaction(storeName, writing ? 'readwrite' : 'readonly');
      const store = transaction.objectStore(storeName);
      const request = writing ? (next === null ? store.delete(key) : store.put(next, key)) : store.get(key);
      transaction.oncomplete = () => resolve(writing ? next : request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}
