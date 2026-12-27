import type { QueryClient, QueryKey } from '@tanstack/react-query';

const DB_NAME = 'koiro-query-cache';
const DB_VERSION = 1;
const STORE_NAME = 'entries';

/** 持久化缓存最长保留 7 天 */
export const CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7;

/** 冷启动恢复最多等待 300ms，异常环境绝不阻塞首屏挂载 */
const HYDRATE_TIMEOUT_MS = 300;

interface PersistedEntry {
  queryHash: string;
  queryKey: QueryKey;
  data: unknown;
  dataUpdatedAt: number;
}

/**
 * 哪些查询结果应该落盘持久化：
 * - 所有浏览、会话、列表、详情查询都缓存，以便离线切换栏目秒开兜底
 * - 排除编辑表单初值 `['songs', 'input', ...]`，避免离线陈旧初值覆盖线上修改
 */
export function shouldPersistQueryKey(queryKey: QueryKey): boolean {
  if (queryKey.length === 0) return false;
  if (queryKey[0] === 'songs' && queryKey[1] === 'input') return false;
  return true;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
/** 所有写/删/清空操作串行执行，避免 clearPersistedCache 与随后的 setQueryData 落盘发生竞态 */
let writeQueue: Promise<void> = Promise.resolve();

function enqueueWrite(task: () => Promise<void>): Promise<void> {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'queryHash' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function readAllEntries(): Promise<PersistedEntry[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).getAll();
      request.onsuccess = () =>
        resolve((request.result as PersistedEntry[] | undefined) ?? []);
      request.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function writeEntry(entry: PersistedEntry): Promise<void> {
  return enqueueWrite(async () => {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  });
}

function deleteEntry(queryHash: string): Promise<void> {
  return enqueueWrite(async () => {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(queryHash);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  });
}

/** 退出登录、切换账号或 401 失效时清空所有本地缓存，防止跨账号泄露 */
export function clearPersistedCache(): Promise<void> {
  return enqueueWrite(async () => {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  });
}

/** 仅清空离线浏览数据，保留 session（用于缓存管理页手动清理而不退出登录） */
export function clearPersistedDataKeepSession(): Promise<void> {
  return enqueueWrite(async () => {
    const entries = await readAllEntries();
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const entry of entries) {
          if (entry.queryKey[0] !== 'session') {
            store.delete(entry.queryHash);
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  });
}

/** 统计当前 IndexedDB 持久化条数与估算字节数（不包含 session） */
export async function getPersistedDataStats(): Promise<{
  count: number;
  bytes: number;
}> {
  const entries = await readAllEntries();
  let count = 0;
  let bytes = 0;
  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  for (const entry of entries) {
    if (entry.queryKey[0] === 'session') continue;
    count += 1;
    try {
      const serialized = JSON.stringify(entry.data);
      bytes += encoder
        ? encoder.encode(serialized).byteLength
        : serialized.length * 2;
    } catch {
      // ignore
    }
  }
  return { count, bytes };
}

/** 启动时从 IndexedDB 预热缓存到 QueryClient；超过 7 天的条目跳过并顺手清理 */
export async function hydrateQueryCache(client: QueryClient): Promise<void> {
  const load = async () => {
    const entries = await readAllEntries();
    const cutoff = Date.now() - CACHE_MAX_AGE_MS;
    const expiredHashes: string[] = [];

    for (const entry of entries) {
      if (
        !entry ||
        !Array.isArray(entry.queryKey) ||
        !shouldPersistQueryKey(entry.queryKey) ||
        entry.data === undefined
      ) {
        continue;
      }
      if (entry.dataUpdatedAt < cutoff) {
        expiredHashes.push(entry.queryHash);
        continue;
      }
      client.setQueryData(entry.queryKey, entry.data, {
        updatedAt: entry.dataUpdatedAt,
      });
    }

    for (const hash of expiredHashes) {
      void deleteEntry(hash);
    }
  };

  await Promise.race([
    load(),
    new Promise<void>((resolve) => setTimeout(resolve, HYDRATE_TIMEOUT_MS)),
  ]);
}

/** 订阅 QueryCache，成功获取新数据时增量落盘 */
export function attachQueryPersistence(client: QueryClient): () => void {
  return client.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'success') {
      const { query } = event;
      const queryKey: unknown = query.queryKey;
      if (
        query.state.data === undefined ||
        !Array.isArray(queryKey) ||
        !shouldPersistQueryKey(queryKey)
      ) {
        return;
      }
      void writeEntry({
        queryHash: query.queryHash,
        queryKey,
        data: query.state.data,
        dataUpdatedAt: query.state.dataUpdatedAt,
      });
    } else if (event.type === 'removed') {
      void deleteEntry(event.query.queryHash);
    }
  });
}
