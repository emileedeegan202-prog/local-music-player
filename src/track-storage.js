const DB_NAME = "local-music-player";
const DB_VERSION = 1;
const STORE_NAME = "tracks";
const PREFERENCES_KEY = "local-music-player-preferences";

export function createStoredTrackRecord(track, file) {
  return {
    storageKey: track.storageKey,
    title: track.title,
    fileName: track.fileName,
    type: track.type,
    size: track.size,
    extension: track.extension,
    unsupported: track.unsupported,
    duration: track.duration,
    blob: file,
    savedAt: Date.now(),
  };
}

export function restoreTrackFromRecord(record, index, urlFactory = URL.createObjectURL) {
  return {
    id: `track-${index}`,
    storageKey: record.storageKey,
    title: record.title,
    fileName: record.fileName,
    type: record.type,
    size: record.size,
    extension: record.extension,
    unsupported: record.unsupported,
    duration: Number(record.duration ?? 0),
    savedAt: Number(record.savedAt ?? 0),
    url: urlFactory(record.blob),
  };
}

export function formatStorageSize(bytes) {
  const size = Number(bytes ?? 0);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Number((size / 1024).toFixed(1))} KB`;
  if (size < 1024 * 1024 * 1024) return `${Number((size / 1024 / 1024).toFixed(1))} MB`;
  return `${Number((size / 1024 / 1024 / 1024).toFixed(1))} GB`;
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.addEventListener("complete", resolve);
    transaction.addEventListener("abort", () => reject(transaction.error));
    transaction.addEventListener("error", () => reject(transaction.error));
  });
}

export function openTrackDatabase() {
  const request = indexedDB.open(DB_NAME, DB_VERSION);

  request.addEventListener("upgradeneeded", () => {
    const database = request.result;
    if (!database.objectStoreNames.contains(STORE_NAME)) {
      database.createObjectStore(STORE_NAME, { keyPath: "storageKey" });
    }
  });

  return requestToPromise(request);
}

export async function loadStoredTracks(urlFactory = URL.createObjectURL) {
  const database = await openTrackDatabase();
  const transaction = database.transaction(STORE_NAME, "readonly");
  const store = transaction.objectStore(STORE_NAME);
  const records = await requestToPromise(store.getAll());
  database.close();

  return records
    .sort((left, right) => Number(left.savedAt ?? 0) - Number(right.savedAt ?? 0))
    .map((record, index) => restoreTrackFromRecord(record, index, urlFactory));
}

export async function saveStoredTracks(trackFilePairs) {
  if (!trackFilePairs.length) return;

  const database = await openTrackDatabase();
  const transaction = database.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);

  trackFilePairs.forEach(({ track, file }) => {
    store.put(createStoredTrackRecord(track, file));
  });

  await transactionDone(transaction);
  database.close();
}

export async function deleteStoredTrack(storageKey) {
  if (!storageKey) return;

  const database = await openTrackDatabase();
  const transaction = database.transaction(STORE_NAME, "readwrite");
  transaction.objectStore(STORE_NAME).delete(storageKey);
  await transactionDone(transaction);
  database.close();
}

export async function clearStoredTracks() {
  const database = await openTrackDatabase();
  const transaction = database.transaction(STORE_NAME, "readwrite");
  transaction.objectStore(STORE_NAME).clear();
  await transactionDone(transaction);
  database.close();
}

export async function getStorageSummary() {
  const database = await openTrackDatabase();
  const transaction = database.transaction(STORE_NAME, "readonly");
  const records = await requestToPromise(transaction.objectStore(STORE_NAME).getAll());
  database.close();

  const bytes = records.reduce((total, record) => total + Number(record.size ?? 0), 0);
  return {
    count: records.length,
    bytes,
    label: formatStorageSize(bytes),
  };
}

export function loadPreferences() {
  try {
    return JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function savePreferences(preferences) {
  localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
}
