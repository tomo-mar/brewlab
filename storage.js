(function (global) {
  'use strict';

  const DB_NAME = 'brewlab_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'app_data';
  const DATA_KEY = 'recipes_payload';
  const LEGACY_LS_KEY = 'brewlab_coffee_recipes_v2';
  const SCHEMA_VERSION = '1.2';

  const INITIAL_RECIPES = [
    {
      id: 'recipe-light-specialty-01',
      title: '浅煎りスペシャリティコーヒー レシピ',
      roastLevel: '浅煎り',
      coffeeWeight: 16,
      totalWater: 240,
      waterTemp: 89,
      grindSetting: '19click',
      grinder: 'TIMEMORE C3S',
      targetFinishTime: '2:30',
      points: '浅煎りは成分が出にくいため、前半（1〜2投目）でしっかり攪拌して甘みと明るい酸味を引き出し、後半は優しく注いで2:30で外すことでクリアな後味に仕上げる。',
      updatedAt: '2026-11-27T14:50:00+09:00',
      steps: [
        { id: 'step-l1', timeRange: '0:00〜0:30', label: '1投目（蒸らし）', pourAmount: 40, totalAmount: 40, note: '粉全体に素早く均一にお湯を行き渡らせ（10秒程度を目安にやや勢いよく）、0:30までしっかり蒸らす。' },
        { id: 'step-l2', timeRange: '0:30〜1:10', label: '2投目', pourAmount: 80, totalAmount: 120, note: '中心から外側へ「の」の字を描き、外側から中心へ戻るように注ぐ。粉全体をしっかり攪拌して明るい酸味と甘みを引き出す。' },
        { id: 'step-l3', timeRange: '1:10〜1:40', label: '3投目', pourAmount: 60, totalAmount: 180, note: '水位が下がりきる前に、中心から小さな円を描くように均一に注ぎ、味のバランスとボディ感を整える。' },
        { id: 'step-l4', timeRange: '1:40〜2:10', label: '4投目', pourAmount: 60, totalAmount: 240, note: '粉を動かしすぎないよう中心付近へ優しく細めに注ぎ、濃度を調整しながら2:10までに240gを注ぎ切る。' },
        { id: 'step-l5', timeRange: '2:30', label: '抽出完了', pourAmount: 0, totalAmount: 240, note: '2:30でドリッパーを外す（落ち切り目安。時間が過ぎる場合も雑味を防ぐためここで外す）。' }
      ],
      logs: []
    },
    {
      id: 'recipe-medium-mocha-02',
      title: '中煎りモカブレンド レシピ',
      roastLevel: '中煎り',
      coffeeWeight: 16,
      totalWater: 240,
      waterTemp: 85,
      grindSetting: '19click',
      grinder: 'TIMEMORE C3S',
      targetFinishTime: '2:20',
      points: '2:20でドリッパーを外すことで後半の雑味や渋みをカットし、中煎りの甘みとモカの香りを引き出す。',
      updatedAt: '2026-11-27T14:50:00+09:00',
      steps: [
        { id: 'step-m1', timeRange: '0:00〜0:30', label: '1投目（蒸らし）', pourAmount: 40, totalAmount: 40, note: '粉全体に均一にお湯が行き渡るよう注ぎ、0:30まで蒸らす。' },
        { id: 'step-m2', timeRange: '0:30〜1:05', label: '2投目', pourAmount: 70, totalAmount: 110, note: '中心から外側へ「の」の字を描くように注ぐ。' },
        { id: 'step-m3', timeRange: '1:05〜1:35', label: '3投目', pourAmount: 70, totalAmount: 180, note: '水位が下がりきる前に注ぐ。' },
        { id: 'step-m4', timeRange: '1:35〜2:00', label: '4投目', pourAmount: 60, totalAmount: 240, note: '2:00までに累計240gまで注ぎ切る。' },
        { id: 'step-m5', timeRange: '2:20', label: '抽出完了', pourAmount: 0, totalAmount: 240, note: 'お湯が完全に落ち切るのを待たず、2:20ちょうどでドリッパーを外す。' }
      ],
      logs: []
    }
  ];

  let activeEngine = 'IndexedDB + localStorage';

  function cloneDeep(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function normalizePayload(raw) {
    const now = new Date().toISOString();
    const recipes = Array.isArray(raw && raw.recipes) ? cloneDeep(raw.recipes) : cloneDeep(INITIAL_RECIPES);
    return {
      version: SCHEMA_VERSION,
      updatedAt: (raw && typeof raw.updatedAt === 'string' && raw.updatedAt) ? raw.updatedAt : now,
      recipes: recipes.map((r) => ({
        ...r,
        steps: Array.isArray(r.steps) ? r.steps : [],
        logs: Array.isArray(r.logs) ? r.logs : []
      })),
      deletedIds: (raw && raw.deletedIds && typeof raw.deletedIds === 'object' && !Array.isArray(raw.deletedIds))
        ? { ...raw.deletedIds }
        : {},
      deletedLogIds: (raw && raw.deletedLogIds && typeof raw.deletedLogIds === 'object' && !Array.isArray(raw.deletedLogIds))
        ? { ...raw.deletedLogIds }
        : {}
    };
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        activeEngine = 'localStorage';
        reject(new Error('IndexedDB is unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => {
        activeEngine = 'IndexedDB + localStorage';
        resolve(req.result);
      };
      req.onerror = () => {
        activeEngine = 'localStorage';
        reject(req.error || new Error('Failed to open IndexedDB'));
      };
    });
  }

  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  }

  async function idbSet(key, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(value, key);
      req.onsuccess = () => resolve(value);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  }

  function readLegacyLocalStorage() {
    try {
      const raw = localStorage.getItem(LEGACY_LS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.recipes)) {
        return parsed;
      }
    } catch (err) {
      console.warn('Failed to parse legacy localStorage data:', err);
    }
    return null;
  }

  function writeLocalStorageMirror(payload) {
    try {
      localStorage.setItem(LEGACY_LS_KEY, JSON.stringify(payload));
    } catch (err) {
      console.warn('Failed to mirror payload to localStorage:', err);
    }
  }

  async function savePayload(payload, options = {}) {
    const normalized = normalizePayload({
      ...payload,
      updatedAt: (options.preserveUpdatedAt && payload && payload.updatedAt)
        ? payload.updatedAt
        : new Date().toISOString()
    });

    writeLocalStorageMirror(normalized);
    try {
      await idbSet(DATA_KEY, normalized);
    } catch (err) {
      console.warn('IndexedDB write failed, kept in localStorage:', err);
    }
    return normalized;
  }

  async function loadPayload() {
    try {
      const fromIdb = await idbGet(DATA_KEY);
      if (fromIdb && Array.isArray(fromIdb.recipes)) {
        const normalized = normalizePayload(fromIdb);
        writeLocalStorageMirror(normalized);
        return normalized;
      }
    } catch (err) {
      console.warn('IndexedDB read failed, checking localStorage:', err);
    }

    const fromLs = readLegacyLocalStorage();
    if (fromLs) {
      const migrated = normalizePayload(fromLs);
      return savePayload(migrated, { preserveUpdatedAt: true });
    }

    const seeded = normalizePayload({
      version: SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
      recipes: cloneDeep(INITIAL_RECIPES),
      deletedIds: {},
      deletedLogIds: {}
    });
    return savePayload(seeded, { preserveUpdatedAt: true });
  }

  async function requestPersistentStorage() {
    const result = {
      supported: false,
      persisted: false,
      usageBytes: null,
      quotaBytes: null
    };

    try {
      if (navigator.storage && typeof navigator.storage.persisted === 'function') {
        result.supported = true;
        let alreadyPersisted = await navigator.storage.persisted();
        if (!alreadyPersisted && typeof navigator.storage.persist === 'function') {
          alreadyPersisted = await navigator.storage.persist();
        }
        result.persisted = Boolean(alreadyPersisted);
      }
      if (navigator.storage && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        result.usageBytes = typeof est.usage === 'number' ? est.usage : null;
        result.quotaBytes = typeof est.quota === 'number' ? est.quota : null;
      }
    } catch (err) {
      console.warn('Storage persistence check failed:', err);
    }
    return result;
  }

  async function getStorageInfo() {
    let persisted = false;
    let usageBytes = null;
    let quotaBytes = null;

    try {
      if (navigator.storage && typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
      if (navigator.storage && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        usageBytes = typeof est.usage === 'number' ? est.usage : null;
        quotaBytes = typeof est.quota === 'number' ? est.quota : null;
      }
    } catch (err) {
      console.warn('getStorageInfo warning:', err);
    }

    return {
      engine: activeEngine,
      persisted,
      usageBytes,
      quotaBytes
    };
  }

  function exportPayloadJson(payload) {
    const clean = normalizePayload(payload);
    return JSON.stringify({
      version: SCHEMA_VERSION,
      updatedAt: clean.updatedAt,
      recipes: clean.recipes,
      deletedIds: clean.deletedIds,
      deletedLogIds: clean.deletedLogIds
    }, null, 2);
  }

  function parseImportedJson(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || !Array.isArray(parsed.recipes)) {
      throw new Error('Invalid recipe backup format');
    }
    return normalizePayload(parsed);
  }

  global.BrewStorage = {
    SCHEMA_VERSION,
    INITIAL_RECIPES,
    openDb,
    loadPayload,
    savePayload,
    requestPersistentStorage,
    getStorageInfo,
    exportPayloadJson,
    parseImportedJson,
    normalizePayload
  };
})(typeof window !== 'undefined' ? window : globalThis);
