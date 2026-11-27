import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PoolClient } from 'pg';
import { query } from '../../config/database';

export type StorageProviderName = 'MOCK' | 'LOCAL' | 'R2' | 'DATABASE';

export type StoredDocument = {
  provider: StorageProviderName;
  status: 'MOCK_NOT_PERSISTED' | 'STORED';
  key: string | null;
};

export type R2BucketLike = {
  put(key: string, value: ArrayBuffer | Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(key: string): Promise<void>;
};

const r2Context = new AsyncLocalStorage<R2BucketLike | undefined>();

export function withDocumentBucket<T>(bucket: R2BucketLike | undefined, run: () => Promise<T>): Promise<T> {
  return r2Context.run(bucket, run);
}

export interface DocumentStorageProvider {
  readonly code: StorageProviderName;
  store(bytes: Buffer, key: string, mimeType: string, documentId: string, client?: PoolClient): Promise<StoredDocument>;
  read(key: string | null, documentId: string): Promise<Buffer | null>;
  remove(key: string | null, documentId: string): Promise<void>;
}

export class MockDocumentStorageProvider implements DocumentStorageProvider {
  readonly code = 'MOCK' as const;

  async store(): Promise<StoredDocument> {
    return { provider: 'MOCK', status: 'MOCK_NOT_PERSISTED', key: null };
  }

  async read(): Promise<Buffer | null> {
    return null;
  }

  async remove(): Promise<void> {}
}

export class LocalDocumentStorageProvider implements DocumentStorageProvider {
  readonly code = 'LOCAL' as const;
  private readonly root: string;

  constructor(root = process.env.DOCUMENT_STORAGE_DIR || path.resolve(process.cwd(), 'uploads/documents')) {
    this.root = path.resolve(root);
  }

  private resolveKey(key: string): string {
    const clean = key.replace(/^\/+/, '');
    const target = path.resolve(this.root, clean);
    if (!target.startsWith(`${this.root}${path.sep}`)) {
      throw new Error('Invalid document storage key');
    }
    return target;
  }

  async store(bytes: Buffer, key: string): Promise<StoredDocument> {
    const target = this.resolveKey(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bytes);
    return { provider: 'LOCAL', status: 'STORED', key };
  }

  async read(key: string | null): Promise<Buffer | null> {
    if (!key) return null;
    try {
      return await fs.readFile(this.resolveKey(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async remove(key: string | null): Promise<void> {
    if (!key) return;
    await fs.rm(this.resolveKey(key), { force: true });
  }
}

export class R2DocumentStorageProvider implements DocumentStorageProvider {
  readonly code = 'R2' as const;

  constructor(private readonly bucket: R2BucketLike | undefined) {}

  private requireBucket(): R2BucketLike {
    if (!this.bucket) throw new Error('Private R2 storage is not configured');
    return this.bucket;
  }

  async store(bytes: Buffer, key: string, mimeType: string): Promise<StoredDocument> {
    await this.requireBucket().put(key, bytes, { httpMetadata: { contentType: mimeType } });
    return { provider: 'R2', status: 'STORED', key };
  }

  async read(key: string | null): Promise<Buffer | null> {
    if (!key) return null;
    const obj = await this.requireBucket().get(key);
    if (!obj) return null;
    return Buffer.from(await obj.arrayBuffer());
  }

  async remove(key: string | null): Promise<void> {
    if (!key) return;
    await this.requireBucket().delete(key);
  }
}

export class DatabaseDocumentStorageProvider implements DocumentStorageProvider {
  readonly code = 'DATABASE' as const;

  async store(bytes: Buffer, key: string, _mimeType: string, documentId: string, client?: PoolClient): Promise<StoredDocument> {
    const run = (sql: string, params: unknown[]) => client ? client.query(sql, params) : query(sql, params);
    await run(
      `INSERT INTO document_contents (document_id, content) VALUES ($1, $2)
       ON CONFLICT (document_id) DO UPDATE SET content = EXCLUDED.content`,
      [documentId, bytes]
    );
    return { provider: 'DATABASE', status: 'STORED', key };
  }

  async read(_key: string | null, documentId: string): Promise<Buffer | null> {
    const result = await query<{ content: Buffer }>(`SELECT content FROM document_contents WHERE document_id = $1`, [documentId]);
    return result.rows[0]?.content ?? null;
  }

  async remove(_key: string | null, documentId: string): Promise<void> {
    await query(`DELETE FROM document_contents WHERE document_id = $1`, [documentId]);
  }
}

export function documentStorageFor(parentType: string): DocumentStorageProvider {
  const configured = (process.env.DOCUMENT_STORAGE || '').trim().toLowerCase();
  const bucket = r2Context.getStore();
  if (configured === 'mock') return new MockDocumentStorageProvider();
  if (configured === 'r2' || bucket) return new R2DocumentStorageProvider(bucket);
  if (configured === 'local') return new LocalDocumentStorageProvider();
  if (configured === 'database') return new DatabaseDocumentStorageProvider();
  if (parentType === 'PRODUCT') {
    return process.env.RUNTIME === 'worker'
      ? new DatabaseDocumentStorageProvider()
      : new LocalDocumentStorageProvider();
  }
  return new MockDocumentStorageProvider();
}

export function storageByName(provider: StorageProviderName): DocumentStorageProvider {
  if (provider === 'R2') return new R2DocumentStorageProvider(r2Context.getStore());
  if (provider === 'LOCAL') return new LocalDocumentStorageProvider();
  if (provider === 'DATABASE') return new DatabaseDocumentStorageProvider();
  return new MockDocumentStorageProvider();
}
