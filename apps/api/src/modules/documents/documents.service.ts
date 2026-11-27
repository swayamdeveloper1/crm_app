import { Request } from 'express';
import { query } from '../../config/database';
import { PermissionScope } from '../../constants/access';
import { AppError } from '../../utils/appError';
import { bestScope, PermissionGrant } from '../access/accessControl';
import { findAccount, scopeClause } from '../accounts/accounts.repository';
import { requestContext } from '../audit/audit.service';
import { insertAudit } from '../audit/audit.repository';
import { findContact } from '../contacts/contacts.repository';
import { findProject } from '../projects/projects.repository';
import { checkDocumentFile } from './documents.files';
import { documentStorage } from './documentStorage';

const PARENTS = ['ACCOUNT', 'CONTACT', 'PROJECT', 'OPPORTUNITY', 'QUOTATION', 'COMPLAINT', 'PRODUCT'] as const;
export type ParentType = typeof PARENTS[number];

const READ: Record<ParentType, string> = {
  ACCOUNT: 'accounts.read',
  CONTACT: 'contacts.read',
  PROJECT: 'projects.read',
  OPPORTUNITY: 'opportunities.read',
  QUOTATION: 'quotations.read',
  COMPLAINT: 'complaints.read',
  PRODUCT: 'products.read'
};

const WRITE: Record<ParentType, string> = {
  ACCOUNT: 'accounts.write',
  CONTACT: 'contacts.write',
  PROJECT: 'projects.write',
  OPPORTUNITY: 'opportunities.write',
  QUOTATION: 'quotations.write',
  COMPLAINT: 'complaints.write',
  PRODUCT: 'products.write'
};

type Actor = { id: string; teamId: string | null };
type DocumentRow = {
  id: string;
  document_no: string;
  parent_type: ParentType;
  parent_id: string;
  original_filename: string;
  normalized_filename: string;
  file_extension: string;
  mime_type: string;
  file_size: number;
  storage_provider: 'MOCK';
  storage_status: 'MOCK_NOT_PERSISTED';
  storage_key: null;
  uploaded_by: string;
  uploader_name: string;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
};

function parentType(value: string): ParentType {
  const type = value.trim().toUpperCase();
  if (!PARENTS.includes(type as ParentType)) throw new AppError('Choose a supported record', 400);
  return type as ParentType;
}

function scopeFor(grants: PermissionGrant[], code: string): PermissionScope {
  const scope = bestScope(grants, code);
  if (!scope || scope === 'NONE') throw new AppError('Insufficient permissions for this resource', 403);
  return scope;
}

async function visibleParent(type: ParentType, id: string, scope: PermissionScope, actor: Actor, writing: boolean) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new AppError('Record not found', 404);
  if (type === 'ACCOUNT') {
    const row = await findAccount(id, scope, actor);
    if (!row) throw new AppError('Record not found', 404);
    if (writing && !row.is_active) throw new AppError('Documents cannot be added to an inactive account', 409);
    return;
  }
  if (type === 'CONTACT') {
    const row = await findContact(id, scope, actor);
    if (!row) throw new AppError('Record not found', 404);
    if (writing && !row.is_active) throw new AppError('Documents cannot be added to an inactive contact', 409);
    return;
  }
  if (type === 'PROJECT') {
    const row = await findProject(id, scope, actor);
    if (!row) throw new AppError('Record not found', 404);
    if (writing && !row.is_active) throw new AppError('Documents cannot be added to an inactive project', 409);
    return;
  }
  if (type === 'PRODUCT') {
    const found = await query<{ id: string; is_active: boolean }>(`SELECT id, is_active FROM products WHERE id = $1`, [id]);
    const row = found.rows[0];
    if (!row) throw new AppError('Record not found', 404);
    if (writing && !row.is_active) throw new AppError('Documents cannot be added to an inactive product', 409);
    return;
  }
  const alias = type === 'OPPORTUNITY' ? 'o' : type === 'QUOTATION' ? 'q' : 'c';
  const table = type === 'OPPORTUNITY' ? 'opportunities' : type === 'QUOTATION' ? 'quotations' : 'complaints';
  const params: unknown[] = [id];
  const result = await query(`SELECT ${alias}.id FROM ${table} ${alias} WHERE ${alias}.id = $1 AND ${scopeClause(scope, actor, params, alias)}`, params);
  if (!result.rows[0]) throw new AppError('Record not found', 404);
}

function present(row: DocumentRow) {
  return {
    id: row.id,
    documentNo: row.document_no,
    parentType: row.parent_type,
    parentId: row.parent_id,
    originalFilename: row.original_filename,
    normalizedFilename: row.normalized_filename,
    fileExtension: row.file_extension,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    storageProvider: row.storage_provider,
    storageStatus: row.storage_status,
    storageKey: row.storage_key,
    uploadedBy: row.uploaded_by,
    uploaderName: row.uploader_name,
    createdAt: row.created_at,
    downloadable: false,
    message: 'Development mock upload only. File content is not permanently stored.'
  };
}

const SELECT_DOCUMENT = `
  SELECT d.id, d.document_no, d.parent_type, d.parent_id, d.original_filename, d.normalized_filename,
         d.file_extension, d.mime_type, d.file_size, d.storage_provider, d.storage_status, d.storage_key,
         d.uploaded_by, u.full_name AS uploader_name, d.created_at, d.updated_at, d.deleted_at
  FROM documents d
  JOIN users u ON u.id = d.uploaded_by
`;

export async function listDocuments(grants: PermissionGrant[], actor: Actor, parentRaw: string, parentId: string, page: number, pageSize: number) {
  const type = parentType(parentRaw);
  const scope = scopeFor(grants, READ[type]);
  await visibleParent(type, parentId, scope, actor, false);
  const offset = (page - 1) * pageSize;
  const [rows, total] = await Promise.all([
    query<DocumentRow>(`${SELECT_DOCUMENT} WHERE d.parent_type = $1 AND d.parent_id = $2 AND d.deleted_at IS NULL ORDER BY d.created_at DESC LIMIT $3 OFFSET $4`, [type, parentId, pageSize, offset]),
    query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM documents WHERE parent_type = $1 AND parent_id = $2 AND deleted_at IS NULL`, [type, parentId])
  ]);
  return { items: rows.rows.map(present), total: total.rows[0].count, page, pageSize };
}

async function loadVisible(id: string, grants: PermissionGrant[], actor: Actor, writing: boolean) {
  const found = await query<DocumentRow>(`${SELECT_DOCUMENT} WHERE d.id = $1 AND d.deleted_at IS NULL`, [id]);
  const row = found.rows[0];
  if (!row) throw new AppError('Document not found', 404);
  const scope = scopeFor(grants, (writing ? WRITE : READ)[row.parent_type]);
  await visibleParent(row.parent_type, row.parent_id, scope, actor, false);
  return row;
}

export async function getDocument(id: string, grants: PermissionGrant[], actor: Actor) {
  return present(await loadVisible(id, grants, actor, false));
}

export async function uploadDocument(grants: PermissionGrant[], actor: Actor, parentRaw: string, parentId: string, filename: string, declaredMime: string, bytes: Buffer, req: Request) {
  const type = parentType(parentRaw);
  const scope = scopeFor(grants, WRITE[type]);
  await visibleParent(type, parentId, scope, actor, true);
  let checked;
  try {
    checked = checkDocumentFile(filename, declaredMime, bytes);
  } catch (error) {
    throw new AppError(error instanceof Error ? error.message : 'The file is not allowed', 400);
  }
  const stored = await documentStorage().store(bytes);
  const created = await query<DocumentRow>(
    `INSERT INTO documents (
       document_no, parent_type, parent_id, original_filename, normalized_filename, file_extension, mime_type, file_size,
       storage_provider, storage_status, storage_key, uploaded_by
     ) VALUES (
       'DOC-' || lpad(nextval('document_no_seq')::text, 6, '0'), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11
     ) RETURNING id`,
    [type, parentId, checked.originalFilename, checked.normalizedFilename, checked.extension, checked.mimeType, checked.size, stored.provider, stored.status, stored.key, actor.id]
  );
  await insertAudit({
    actorUserId: actor.id,
    action: 'document.uploaded',
    entityType: 'document',
    entityId: created.rows[0].id,
    metadata: { parentType: type, parentId, extension: checked.extension, fileSize: checked.size, storageStatus: stored.status },
    ...requestContext(req)
  });
  const saved = await query<DocumentRow>(`${SELECT_DOCUMENT} WHERE d.id = $1`, [created.rows[0].id]);
  return present(saved.rows[0]);
}

export async function deleteDocument(id: string, grants: PermissionGrant[], actor: Actor, req: Request) {
  const row = await loadVisible(id, grants, actor, true);
  await query(`UPDATE documents SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND deleted_at IS NULL`, [row.id]);
  await insertAudit({
    actorUserId: actor.id,
    action: 'document.deleted',
    entityType: 'document',
    entityId: row.id,
    metadata: { parentType: row.parent_type, parentId: row.parent_id, storageStatus: row.storage_status },
    ...requestContext(req)
  });
  return { id: row.id, deleted: true };
}

export async function downloadDocument(id: string, grants: PermissionGrant[], actor: Actor) {
  await loadVisible(id, grants, actor, false);
  throw new AppError('This development upload has no stored file. Mock files cannot be downloaded.', 409);
}
