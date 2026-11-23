export type StoredDocument = {
  provider: 'MOCK';
  status: 'MOCK_NOT_PERSISTED';
  key: null;
};

export interface DocumentStorageProvider {
  readonly code: 'MOCK' | 'R2';
  store(bytes: Buffer): Promise<StoredDocument>;
}

export class MockDocumentStorageProvider implements DocumentStorageProvider {
  readonly code = 'MOCK' as const;

  async store(_bytes: Buffer): Promise<StoredDocument> {
    return { provider: 'MOCK', status: 'MOCK_NOT_PERSISTED', key: null };
  }
}

export class R2DocumentStorageProvider implements DocumentStorageProvider {
  readonly code = 'R2' as const;

  async store(): Promise<StoredDocument> {
    throw new Error('Private R2 storage is not configured');
  }
}

export function documentStorage(): DocumentStorageProvider {
  return new MockDocumentStorageProvider();
}
