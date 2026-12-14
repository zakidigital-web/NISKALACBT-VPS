import type { E2EEEnvelope, Exam, Question } from '../types/cbt';

const DB_NAME = 'niskala_cbt_offline_db';
const DB_VERSION = 1;
const STORE_DRAFTS = 'exam_drafts';
const STORE_OUTBOX = 'sync_outbox';

export interface OfflineExamDraft {
  sessionId: string;
  exam: Exam;
  questions: Question[];
  publicKeyPem: string;
  answers: Record<string, unknown>;
  flaggedIds: string[];
  remainingSeconds: number;
  offlineViolations: Array<{ eventType: string; description: string; timestamp: string }>;
  updatedAt: string;
}

export interface QueuedSubmissionItem {
  sessionId: string;
  examTitle: string;
  envelope: E2EEEnvelope;
  queuedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS, { keyPath: 'sessionId' });
      }
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        db.createObjectStore(STORE_OUTBOX, { keyPath: 'sessionId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveExamDraft(draft: OfflineExamDraft): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    tx.objectStore(STORE_DRAFTS).put(draft);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadExamDraft(sessionId: string): Promise<OfflineExamDraft | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DRAFTS, 'readonly');
    const req = tx.objectStore(STORE_DRAFTS).get(sessionId);
    req.onsuccess = () => resolve((req.result as OfflineExamDraft) || null);
    req.onerror = () => reject(req.error);
  });
}

export async function clearExamDraft(sessionId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    tx.objectStore(STORE_DRAFTS).delete(sessionId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function enqueueEncryptedSubmission(item: QueuedSubmissionItem): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getPendingOutboxItems(): Promise<QueuedSubmissionItem[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readonly');
    const req = tx.objectStore(STORE_OUTBOX).getAll();
    req.onsuccess = () => resolve((req.result as QueuedSubmissionItem[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function removeOutboxItem(sessionId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).delete(sessionId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
