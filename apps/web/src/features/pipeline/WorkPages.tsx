import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { recordPath } from '../crm/NotificationCenter';
import { apiMultipart, apiRequest } from '../../services/api';
import { OptionSelect } from '../../components/forms/LinkedSelects';
import { ConfirmDialog } from '../../components/crm/ConfirmDialog';
import { DataTable } from '../../components/crm/DataTable';
import { EmptyState, ErrorState, LoadingState, Notice } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { StatusBadge } from '../../components/crm/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { formatWhen } from '../../lib/formatWhen';
import { ActivityHistory } from './ActivityHistory';
import { FilterPanel } from '../../components/crm/FilterPanel';
import { ListPager } from './ListPager';
import { optionIdAfterOptionsLoad } from './productFormOptions';
import { CURRENCY_CONFIG, formatMoney } from '../../lib/money';
import { mimeForFile } from '../documents/safeUpload';
import { ProductAttachmentField, ProductAttachmentItem } from './ProductAttachmentField';
import { ProductAttachmentModal, ProductAttachmentsCell } from './ProductAttachmentPreview';

type Row = Record<string, string | number | boolean | null>;

function Shell({ title, crumb, description, children }: { title: string; crumb: string; description?: string; children: ReactNode }) {
  return <><p className="crumbs">{crumb}</p><div className="crm-head"><div><h1>{title}</h1>{description ? <p>{description}</p> : null}</div></div>{children}</>;
}

export function ActivitiesPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (from) params.set('occurredFrom', new Date(`${from}T00:00:00`).toISOString());
    if (to) params.set('occurredTo', new Date(`${to}T23:59:59`).toISOString());
    let cancelled = false;
    setLoading(true);
    setError('');
    apiRequest(`/activities?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        const body = res as { data: Row[]; pagination?: { totalPages: number; total: number } };
        setRows(body.data);
        setPages({ totalPages: body.pagination?.totalPages ?? 0, total: body.pagination?.total ?? body.data.length });
      })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : 'The list could not be loaded'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [from, to, page, attempt]);
  return (
    <Shell title="Activities" crumb="Sales" description="Activity history for the records you are allowed to see. A logged activity is kept as history and is not edited or deleted.">
      <FilterPanel>
        <label className="crm-field">From<input aria-label="From" type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} /></label>
        <label className="crm-field">To<input aria-label="To" type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} /></label>
      </FilterPanel>
      {error ? <ErrorState message={error} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {loading && !rows ? <LoadingState /> : null}
      {rows && rows.length === 0 ? <EmptyState title="No activities yet"><p>Activities appear when someone records one on an account, enquiry, opportunity, or complaint.</p></EmptyState> : null}
      {rows && rows.length > 0 ? (
        <DataTable caption="Activities">
          <thead><tr><th>When</th><th>Type</th><th>Subject</th><th>Owner</th><th className="col-actions">Actions</th></tr></thead>
          <tbody>
            {rows.map((row) => {
              const id = String(row.id);
              const viewTo = row.recordKind === 'visit' ? `/dashboard/visits/${id}` : row.accountId ? `/dashboard/accounts/${String(row.accountId)}` : undefined;
              const subject = String(row.subject ?? '');
              return (
                <tr key={id}>
                  <td>{formatWhen(row.occurredAt ? String(row.occurredAt) : null)}</td>
                  <td><StatusBadge value={String(row.typeLabel ?? 'ACTIVITY')} /></td>
                  <td><span className="clip" title={subject}>{subject || '—'}</span></td>
                  <td>{String(row.ownerName ?? '—')}</td>
                  <td className="col-actions"><RowActions viewTo={viewTo} /></td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </Shell>
  );
}

type ProductRow = {
  id: string; code: string; name: string; description: string | null; defaultPrice: string; isActive: boolean;
  categoryId: string; unitId: string; taxCategoryId: string; unitLabel: string;
  attachments?: ProductAttachmentItem[];
};

export function ProductsPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<ProductRow[] | null>(null);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [active, setActive] = useState('true');
  const [categories, setCategories] = useState<Array<{ id: string; label: string }>>([]);
  const [currency, setCurrency] = useState<string | null>(CURRENCY_CONFIG.code);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<ProductRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'ok' | 'bad'>('ok');
  const [preview, setPreview] = useState<{ product: ProductRow; item?: ProductAttachmentItem } | null>(null);
  useEffect(() => {
    apiRequest('/masters/reference')
      .then((res) => setCategories(((res.data as { product_categories?: Array<{ id: string; label: string }> }).product_categories) ?? []))
      .catch(() => setCategories([]));
  }, []);
  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '25', active });
    if (q.trim()) params.set('q', q.trim());
    if (categoryId) params.set('categoryId', categoryId);
    let cancelled = false;
    setLoading(true);
    setError('');
    apiRequest(`/products?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        const items = res.data as ProductRow[];
        const pageInfo = res.pagination as { totalPages?: number; total?: number; currencyCode?: string | null } | undefined;
        setRows(items);
        setCurrency(pageInfo?.currencyCode ?? CURRENCY_CONFIG.code);
        setPages({ totalPages: pageInfo?.totalPages ?? 0, total: pageInfo?.total ?? items.length });
      })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : 'The list could not be loaded'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [page, q, categoryId, active, attempt]);
  const deactivate = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setNotice('');
    try {
      await apiRequest(`/products/${pending.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: pending.code,
          name: pending.name,
          categoryId: pending.categoryId,
          unitId: pending.unitId,
          taxCategoryId: pending.taxCategoryId,
          defaultPrice: pending.defaultPrice,
          description: pending.description ?? '',
          isActive: false
        })
      });
      setNoticeTone('ok');
      setNotice(`${pending.name} is inactive. Existing quotations keep this product.`);
      setPending(null);
      setAttempt((current) => current + 1);
    } catch (err: unknown) {
      setNoticeTone('bad');
      setNotice(err instanceof Error ? err.message : 'The product could not be deactivated');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title="Product Catalogue" crumb="Insights" description="Prices and units used on quotations. Deactivating a product keeps it on existing quotations.">
      {notice ? <Notice tone={noticeTone}>{notice}</Notice> : null}
      {can(user, 'products.write') ? <ProductForm onSaved={() => { setPage(1); setAttempt((current) => current + 1); }} /> : null}
      {editing && can(user, 'products.write') ? <ProductForm key={editing.id} product={editing} onSaved={() => { setEditing(null); setAttempt((current) => current + 1); }} onCancel={() => setEditing(null)} /> : null}
      <form className="crm-filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setAttempt((current) => current + 1); }}>
        <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search code or name" aria-label="Search products" />
        <select aria-label="Product category" value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setPage(1); }}>
          <option value="">All categories</option>
          {categories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <select aria-label="Active products" value={active} onChange={(event) => { setActive(event.target.value); setPage(1); }}>
          <option value="true">Active</option>
          <option value="false">Active and inactive</option>
        </select>
        <button className="btn btn-outline" type="submit">Search</button>
      </form>
      {error ? <ErrorState message={`The product list could not be loaded. ${error}`} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {loading && !rows ? <LoadingState /> : null}
      {rows && rows.length === 0 ? <EmptyState title="No products yet"><p>Products you add will be listed here.</p></EmptyState> : null}
      {rows && rows.length > 0 ? (
        <DataTable caption="Product catalogue">
          <thead><tr><th>Code</th><th>Name</th><th className="num">Price</th><th>Unit</th><th>Attachments</th><th>Status</th><th className="col-actions">Actions</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="b">{row.code}</td>
                <td><span className="clip" title={row.name}>{row.name}</span></td>
                <td className="num">{formatMoney(currency, row.defaultPrice)}</td>
                <td>{row.unitLabel}</td>
                <td>
                  <ProductAttachmentsCell
                    attachments={row.attachments ?? []}
                    onPreview={(item) => setPreview({ product: row, item })}
                    onShowAll={() => setPreview({ product: row })}
                  />
                </td>
                <td><StatusBadge value={row.isActive ? 'ACTIVE' : 'INACTIVE'} /></td>
                <td className="col-actions">
                  <RowActions
                    onEdit={can(user, 'products.write') ? () => setEditing(row) : undefined}
                    onDeactivate={can(user, 'products.write') && row.isActive ? () => setPending(row) : undefined}
                    deactivateTitle="Deactivate"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
      {pending ? (
        <ConfirmDialog title={`Deactivate ${pending.name}?`} confirmLabel="Deactivate product" busy={busy} onConfirm={deactivate} onCancel={() => { if (!busy) setPending(null); }}>
          <p>{pending.code} stays in the catalogue and on existing quotations. It cannot be chosen for a new quotation. Nothing is permanently deleted.</p>
        </ConfirmDialog>
      ) : null}
      {preview ? (
        <ProductAttachmentModal
          productTitle={`${preview.product.code} — ${preview.product.name}`}
          attachments={preview.product.attachments ?? []}
          initialItem={preview.item}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </Shell>
  );
}

async function uploadProductFile(productId: string, file: File) {
  const formData = new FormData();
  formData.append('parentType', 'PRODUCT');
  formData.append('parentId', productId);
  formData.append('file', new File([file], file.name, { type: mimeForFile(file) }));
  await apiMultipart('/documents', formData);
}

function sameFile(a: File, b: File) {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
}

function ProductForm({ onSaved, product, onCancel }: { onSaved: () => void; product?: ProductRow; onCancel?: () => void }) {
  const [lists, setLists] = useState<Record<string, Array<{ id: string; label: string }>>>({});
  const [notice, setNotice] = useState('');
  const [listsStatus, setListsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? '');
  const [unitId, setUnitId] = useState(product?.unitId ?? '');
  const [taxCategoryId, setTaxCategoryId] = useState(product?.taxCategoryId ?? '');
  const [active, setActive] = useState(product?.isActive !== false);
  const [pendingOff, setPendingOff] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [existingAttachments, setExistingAttachments] = useState<ProductAttachmentItem[]>(product?.attachments ?? []);
  const [loadingAttachments, setLoadingAttachments] = useState(false);
  const [removedIds, setRemovedIds] = useState<string[]>([]);

  useEffect(() => {
    apiRequest('/masters/reference')
      .then((res) => { setLists(res.data as Record<string, Array<{ id: string; label: string }>>); setListsStatus('ready'); })
      .catch(() => { setLists({}); setListsStatus('error'); });
  }, []);

  useEffect(() => {
    if (!product) {
      setExistingAttachments([]);
      setRemovedIds([]);
      return undefined;
    }
    let cancelled = false;
    setLoadingAttachments(true);
    apiRequest(`/documents?parentType=PRODUCT&parentId=${product.id}&page=1&pageSize=100`)
      .then((res) => {
        if (!cancelled) setExistingAttachments((res.data as ProductAttachmentItem[]) ?? []);
      })
      .catch(() => {
        if (!cancelled) setExistingAttachments(product.attachments ?? []);
      })
      .finally(() => {
        if (!cancelled) setLoadingAttachments(false);
      });
    return () => { cancelled = true; };
  }, [product]);

  useEffect(() => {
    const editing = Boolean(product);
    setUnitId((current) => optionIdAfterOptionsLoad(editing, current, lists.units?.[0]?.id));
    setTaxCategoryId((current) => optionIdAfterOptionsLoad(editing, current, lists.tax_categories?.[0]?.id));
  }, [lists, product]);

  const visibleExisting = existingAttachments.filter((item) => !removedIds.includes(item.id));

  const persist = async (body: Record<string, unknown>, reset?: HTMLFormElement) => {
    if (saving) return;
    setSaving(true);
    setNotice('');
    try {
      if (!product) {
        if (pendingFiles.length > 0) {
          const formData = new FormData();
          formData.append('code', String(body.code ?? ''));
          formData.append('name', String(body.name ?? ''));
          formData.append('categoryId', String(body.categoryId ?? ''));
          formData.append('unitId', String(body.unitId ?? ''));
          formData.append('taxCategoryId', String(body.taxCategoryId ?? ''));
          formData.append('defaultPrice', String(body.defaultPrice ?? ''));
          formData.append('description', String(body.description ?? ''));
          formData.append('isActive', String(body.isActive !== false));
          for (const file of pendingFiles) {
            formData.append('files', new File([file], file.name, { type: mimeForFile(file) }));
          }
          await apiMultipart('/products', formData);
        } else {
          await apiRequest('/products', { method: 'POST', body: JSON.stringify(body) });
        }
        setNotice(pendingFiles.length ? 'Product and attachments saved.' : 'Product saved.');
        setPendingOff(null);
        setPendingFiles([]);
        reset?.reset();
        onSaved();
        return;
      }

      await apiRequest(`/products/${product.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body)
      });
      const remaining = [...pendingFiles];
      while (remaining.length > 0) {
        const nextFile = remaining[0];
        await uploadProductFile(product.id, nextFile);
        remaining.shift();
        setPendingFiles([...remaining]);
      }
      if (removedIds.length > 0) {
        for (const docId of removedIds) {
          await apiRequest(`/documents/${docId}`, { method: 'DELETE' });
        }
        setRemovedIds([]);
      }
      setNotice('Product updated.');
      setPendingOff(null);
      onSaved();
    } catch (err: unknown) {
      const fieldErrors = typeof err === 'object' && err !== null && 'errors' in err ? (err as { errors?: Record<string, string> }).errors : undefined;
      const detail = fieldErrors ? Object.values(fieldErrors).filter(Boolean).join(' ') : '';
      setNotice(detail || (err instanceof Error ? err.message : 'The product could not be saved'));
    } finally {
      setSaving(false);
    }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      code: String(form.get('code') ?? ''), name: String(form.get('name') ?? ''), categoryId,
      unitId, taxCategoryId,
      defaultPrice: String(form.get('defaultPrice') ?? ''), description: String(form.get('description') ?? ''), isActive: active
    };
    if (product && !active && product.isActive) {
      setPendingOff(body);
      return;
    }
    await persist(body, event.currentTarget);
  };
  return (
    <form className="crm-card" onSubmit={submit} style={{ marginBottom: 16 }}>
      <h3>{product ? `Edit ${product.code}` : 'Add product'}</h3>
      {product ? <p className="small muted">The product code stays the same. Deactivating it keeps historical quotation lines unchanged.</p> : null}
      <div className="crm-grid g2">
        <label className="crm-field">Code<input name="code" defaultValue={product?.code ?? ''} placeholder="e.g. SP-540" readOnly={Boolean(product)} /></label>
        <label className="crm-field">Name<input name="name" defaultValue={product?.name ?? ''} placeholder="e.g. Solar panel 540W" /></label>
        <OptionSelect label="Category" placeholder="Search and select a category" value={categoryId} selectedLabel={(lists.product_categories ?? []).find((row) => row.id === categoryId)?.label ?? ''} options={(lists.product_categories ?? []).map((row) => ({ id: row.id, label: row.label }))} status={listsStatus} emptyText="No product categories are available." errorText="Catalogue masters could not be loaded." onSelect={setCategoryId} onClear={() => setCategoryId('')} />
        <label className="crm-field">Unit<select name="unitId" value={unitId} onChange={(event) => setUnitId(event.target.value)}>{(lists.units ?? []).map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}</select></label>
        <label className="crm-field">Tax<select name="taxCategoryId" value={taxCategoryId} onChange={(event) => setTaxCategoryId(event.target.value)}>{(lists.tax_categories ?? []).map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}</select></label>
        <label className="crm-field">Default price<input name="defaultPrice" defaultValue={product?.defaultPrice ?? ''} placeholder="Price for one unit" /></label>
        <ProductAttachmentField
          existing={visibleExisting}
          loadingExisting={loadingAttachments}
          pendingFiles={pendingFiles}
          disabled={saving}
          onAddFiles={(files) => setPendingFiles((current) => {
            const next = [...current];
            for (const file of files) {
              if (!next.some((item) => sameFile(item, file))) next.push(file);
            }
            return next;
          })}
          onRemovePending={(index) => setPendingFiles((current) => current.filter((_, idx) => idx !== index))}
          onReplacePending={(index, file) => setPendingFiles((current) => current.map((item, idx) => (idx === index ? file : item)))}
          onRemoveExisting={(id) => setRemovedIds((current) => (current.includes(id) ? current : [...current, id]))}
          onReplaceExisting={(id, file) => {
            setRemovedIds((current) => (current.includes(id) ? current : [...current, id]));
            setPendingFiles((current) => [...current, file]);
          }}
        />
        <label className="crm-field">Description<input name="description" defaultValue={product?.description ?? ''} /></label>
        {product ? <label className="crm-field">Status<select value={active ? 'true' : 'false'} onChange={(event) => setActive(event.target.value === 'true')}><option value="true">Active</option><option value="false">Inactive</option></select></label> : null}
      </div>
      <div className="crm-row" style={{ marginTop: 12 }}>
        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : product ? (active ? 'Save product' : 'Save and deactivate') : 'Save product'}</button>
        {onCancel ? <button className="btn btn-outline" type="button" onClick={onCancel}>Cancel</button> : null}
      </div>
      {notice ? <p role="status" style={{ marginTop: 8 }}>{notice}</p> : null}
      {pendingOff ? (
        <ConfirmDialog title={`Deactivate ${product?.code}?`} confirmLabel="Deactivate product" busy={saving} onConfirm={() => persist(pendingOff)} onCancel={() => { if (!saving) setPendingOff(null); }}>
          <p>{product?.name} stays in the catalogue and on existing quotations. It cannot be chosen for a new quotation.</p>
        </ConfirmDialog>
      ) : null}
    </form>
  );
}

export function NotificationsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const load = (nextPage: number) => {
    setError('');
    setBusy(true);
    apiRequest(`/notifications?page=${nextPage}&pageSize=20`).then((res) => {
      const data = res.data as { items: Row[]; total: number };
      setRows((current) => nextPage === 1 ? data.items : [...(current ?? []), ...data.items]);
      setTotal(data.total);
      setPage(nextPage);
    }).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Notifications could not be loaded')).finally(() => setBusy(false));
  };
  useEffect(() => { load(1); }, []);
  const mark = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await apiRequest(`/notifications/${id}/read`, { method: 'POST' });
      load(1);
    } catch (err: unknown) {
      setBusy(false);
      setError(err instanceof Error ? err.message : 'The notification could not be updated');
    }
  };
  const markAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await apiRequest('/notifications/read-all', { method: 'POST' });
      load(1);
    } catch (err: unknown) {
      setBusy(false);
      setError(err instanceof Error ? err.message : 'Notifications could not be updated');
    }
  };
  return (
    <Shell title="Notifications" crumb="Overview">
      {error ? <div className="crm-card empty" role="alert"><p>{error}</p><button className="btn btn-outline" type="button" onClick={() => load(1)}>Try again</button></div> : null}
      {!error && rows === null ? <div className="crm-card crm-skel" aria-busy="true" /> : null}
      {!error && rows && rows.length === 0 ? <div className="crm-card empty"><p className="b">No notifications yet</p><p>Updates for your records will appear here.</p></div> : null}
      {!error && rows && rows.length > 0 ? (
        <div className="crm-card">
          <button className="btn btn-outline" type="button" disabled={busy} onClick={markAll}>Mark all read</button>
          <ul className="note-history">
            {rows.map((row) => {
              const path = recordPath(String(row.entity_type ?? ''), String(row.entity_id ?? ''));
              return (
                <li key={String(row.id)}>
                  <div>
                    <strong>{String(row.title)}</strong>
                    <p>{String(row.body)}</p>
                  </div>
                  {path ? <Link to={path}>Open record</Link> : null}
                  {row.read_at ? null : <button type="button" disabled={busy} onClick={() => mark(String(row.id))}>Mark read</button>}
                </li>
              );
            })}
          </ul>
          {rows.length < total ? <button className="btn btn-outline" type="button" disabled={busy} onClick={() => load(page + 1)}>Load more</button> : null}
        </div>
      ) : null}
    </Shell>
  );
}

const MASTER_GROUPS: Array<{ id: string; title: string; description: string; kinds: Array<{ key: string; usedBy: string; note?: string; canAdd?: boolean }> }> = [
  {
    id: 'sales',
    title: 'Sales Masters',
    description: 'These options appear in the sales and customer-acquisition workflow.',
    kinds: [
      { key: 'enquiry_sources', usedBy: 'Enquiries' },
      { key: 'enquiry_categories', usedBy: 'Enquiries' },
      { key: 'enquiry_close_reasons', usedBy: 'Enquiries' },
      { key: 'opportunity_stages', usedBy: 'Opportunities', note: 'Stage codes and transitions stay fixed. Only the label can change.' },
      { key: 'opportunity_loss_reasons', usedBy: 'Opportunities' },
      { key: 'activity_types', usedBy: 'Activities' }
    ]
  },
  {
    id: 'service',
    title: 'Service Masters',
    description: 'These options classify complaints, priority and resolution.',
    kinds: [
      { key: 'complaint_categories', usedBy: 'Complaints' },
      { key: 'complaint_priorities', usedBy: 'Complaints' },
      { key: 'complaint_resolution_codes', usedBy: 'Complaints' }
    ]
  },
  {
    id: 'catalogue',
    title: 'Product and Catalogue Masters',
    description: 'These options control product records, product interest categories, and quotation lines.',
    kinds: [
      { key: 'product_categories', usedBy: 'Product Catalogue and quotations' },
      { key: 'units', usedBy: 'Product Catalogue and quotations' },
      { key: 'tax_categories', usedBy: 'Product Catalogue and quotations' },
      { key: 'interest_categories', usedBy: 'Product Interest matrix and cross-sell gaps', canAdd: true },
      { key: 'interest_subcategories', usedBy: 'Product Interest subcategories', canAdd: true }
    ]
  },
  {
    id: 'quotation',
    title: 'Quotation Masters',
    description: 'These settings control quotation conditions and the discount approval threshold.',
    kinds: [{ key: 'quotation_terms', usedBy: 'Quotations' }]
  },
  {
    id: 'tasks',
    title: 'Task and Follow-up Masters',
    description: 'These settings control how follow-up work is prioritized.',
    kinds: [{ key: 'task_priorities', usedBy: 'Tasks' }]
  },
  {
    id: 'customer',
    title: 'Customer Masters',
    description: 'These options classify accounts.',
    kinds: [
      { key: 'account_types', usedBy: 'Accounts', canAdd: true },
      { key: 'industries', usedBy: 'Accounts', canAdd: true }
    ]
  },
  {
    id: 'system',
    title: 'System and Administration',
    description: 'These settings control system-generated notifications.',
    kinds: []
  }
];

function masterTitle(kind: string) {
  return kind.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

type MasterItem = { id: string; label: string; is_active: boolean; category_id?: string; category_label?: string };

export function MastersPage() {
  const [lists, setLists] = useState<Record<string, MasterItem[]> | null>(null);
  const [templates, setTemplates] = useState<Array<{ kind: string; title: string; body: string; is_active: boolean }>>([]);
  const [limit, setLimit] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [group, setGroup] = useState(MASTER_GROUPS[0].id);
  const [query, setQuery] = useState('');
  const load = () => {
    apiRequest('/masters/lists').then((res) => setLists(res.data as Record<string, MasterItem[]>)).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Masters could not be loaded'));
    apiRequest('/masters/notification-templates').then((res) => setTemplates(res.data as Array<{ kind: string; title: string; body: string; is_active: boolean }>)).catch(() => setTemplates([]));
    apiRequest('/masters/discount-policy').then((res) => setLimit(String((res.data as { maxLineDiscountPct: string | null }).maxLineDiscountPct ?? ''))).catch(() => setLimit(''));
  };
  useEffect(() => { load(); }, []);
  const rename = async (kind: string, id: string, label: string, isActive: boolean) => {
    try { await apiRequest(`/masters/${kind}/${id}`, { method: 'PUT', body: JSON.stringify({ label, isActive }) }); setNotice('Master saved.'); load(); }
    catch (err: unknown) { setNotice(err instanceof Error ? err.message : 'Master could not be saved'); }
  };
  const create = async (event: FormEvent<HTMLFormElement>, kind: string) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const categoryId = form.get('categoryId') ? String(form.get('categoryId')) : undefined;
    try {
      await apiRequest(`/masters/${kind}`, {
        method: 'POST',
        body: JSON.stringify({ label: String(form.get('label') ?? ''), isActive: true, ...(categoryId ? { categoryId } : {}) })
      });
      setNotice('Master added.');
      event.currentTarget.reset();
      load();
    } catch (err: unknown) { setNotice(err instanceof Error ? err.message : 'Master could not be added'); }
  };
  if (error) return <Shell title="Masters" crumb="Administration"><p role="alert">{error}</p></Shell>;
  if (!lists) return <Shell title="Masters" crumb="Administration"><div className="crm-card crm-skel" aria-busy="true" /></Shell>;
  const current = MASTER_GROUPS.find((item) => item.id === group) ?? MASTER_GROUPS[0];
  const grouped = new Set(MASTER_GROUPS.flatMap((item) => item.kinds.map((kind) => kind.key)));
  const extras = Object.keys(lists).filter((kind) => !grouped.has(kind));
  return (
    <Shell title="Masters" crumb="Administration">
      <p className="muted">Choose a group, then edit the lists used by that part of the CRM. Referenced values stay in place. Deleting a master is not available.</p>
      {notice ? <p role="status">{notice}</p> : null}
      <div className="tabs" style={{ margin: '12px 0' }}>
        {MASTER_GROUPS.map((item) => <button key={item.id} type="button" className={item.id === current.id ? 'on' : ''} onClick={() => setGroup(item.id)}>{item.title.replace(' Masters', '')}</button>)}
      </div>
      <section className="crm-card">
        <h3>{current.title}</h3>
        <p className="small muted">{current.description}</p>
        {current.id !== 'system' && current.id !== 'quotation' ? (
          <label className="crm-field">Search this group<input value={query} placeholder="Filter this list by name" onChange={(event) => setQuery(event.target.value)} /></label>
        ) : null}
      </section>
      {current.id === 'quotation' ? (
        <section className="crm-card" style={{ marginTop: 12 }}>
          <h3>Discount approval threshold</h3>
          <p className="small muted">Used by Quotations. A line above this percent is flagged for the approver. Every quotation still needs approval. Leave blank when no threshold is configured.</p>
          <form className="crm-row" onSubmit={async (event) => { event.preventDefault(); try { await apiRequest('/masters/discount-policy', { method: 'PUT', body: JSON.stringify({ maxLineDiscountPct: limit || null }) }); setNotice('Discount policy saved.'); } catch (err: unknown) { setNotice(err instanceof Error ? err.message : 'The policy could not be saved'); } }}>
            <label className="crm-field">Maximum line discount %<input value={limit} placeholder="e.g. 10" onChange={(event) => setLimit(event.target.value)} /></label>
            <button className="btn btn-primary" type="submit">Save policy</button>
          </form>
        </section>
      ) : null}
      {current.id === 'system' ? (
        <section className="crm-card" style={{ marginTop: 12 }}>
          <h3>Notification templates</h3>
          <p className="small muted">Used by Notifications. Keep {'{{body}}'} where the record title or number should appear.</p>
          {templates.length === 0 ? <p className="small muted">No templates were returned.</p> : null}
          {templates.map((template) => (
            <form key={template.kind} className="crm-grid g2" onSubmit={async (event) => { event.preventDefault(); const form = new FormData(event.currentTarget); try { await apiRequest(`/masters/notification-templates/${template.kind}`, { method: 'PUT', body: JSON.stringify({ title: String(form.get('title')), body: String(form.get('body')), isActive: true }) }); setNotice('Template saved.'); } catch (err: unknown) { setNotice(err instanceof Error ? err.message : 'The template could not be saved'); } }}>
              <p className="b">{template.kind}{template.is_active ? '' : ' · inactive'}</p>
              <label className="crm-field">Title<input name="title" placeholder="Short notification title" defaultValue={template.title} /></label>
              <label className="crm-field">Message<input name="body" placeholder="Message shown to the employee. Keep {{body}} for the record name." defaultValue={template.body} /></label>
              <button className="btn btn-outline" type="submit">Save</button>
            </form>
          ))}
        </section>
      ) : null}
      {current.kinds.map((kind) => {
        const search = query.trim().toLowerCase();
        const rows = (lists[kind.key] ?? []).filter((row) =>
          row.label.toLowerCase().includes(search) || (row.category_label?.toLowerCase().includes(search) ?? false)
        );
        return (
          <section key={kind.key} className="crm-card" style={{ marginTop: 12 }}>
            <h3>{masterTitle(kind.key)}</h3>
            <p className="small muted">Used by {kind.usedBy}. Active values appear in new records. Inactive values remain on historical records.</p>
            {kind.note ? <p className="small muted">{kind.note}</p> : null}
            {kind.canAdd ? (
              <form className="crm-row" onSubmit={(event) => create(event, kind.key)}>
                {kind.key === 'interest_subcategories' ? (
                  <label className="crm-field">
                    Interest category
                    <select name="categoryId" required defaultValue="">
                      <option value="" disabled>Select category</option>
                      {(lists.interest_categories ?? []).map((cat) => (
                        <option key={cat.id} value={cat.id}>{cat.label}{cat.is_active ? '' : ' (inactive)'}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="crm-field">New name<input name="label" placeholder="Name employees will see in the list" /></label>
                <button className="btn btn-outline" type="submit">Add</button>
              </form>
            ) : null}
            {rows.length === 0 ? <p className="small muted">No matching values.</p> : null}
            <ul className="master-list">{rows.map((row) => <MasterRow key={row.id} row={row} onSave={(label, isActive) => rename(kind.key, row.id, label, isActive)} />)}</ul>
          </section>
        );
      })}
      {current.id === 'customer' && extras.length > 0 ? extras.map((kind) => (
        <section key={kind} className="crm-card" style={{ marginTop: 12 }}>
          <h3>{masterTitle(kind)}</h3>
          <ul className="master-list">{(lists[kind] ?? []).map((row) => <MasterRow key={row.id} row={row} onSave={(label, isActive) => rename(kind, row.id, label, isActive)} />)}</ul>
        </section>
      )) : null}
    </Shell>
  );
}

function MasterRow({ row, onSave }: { row: MasterItem; onSave: (label: string, isActive: boolean) => void }) {
  const [label, setLabel] = useState(row.label);
  const [active, setActive] = useState(row.is_active);
  return (
    <li className="master-row">
      <label className="crm-field">
        {row.category_label ? <span>Name <span className="small muted">· {row.category_label}</span></span> : 'Name'}
        <input value={label} placeholder="Name employees will see" onChange={(event) => setLabel(event.target.value)} />
      </label>
      <label className="master-active"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> {active ? 'Active' : 'Inactive'}</label>
      <button className="btn btn-outline btn-sm" type="button" onClick={() => onSave(label, active)}>Save</button>
    </li>
  );
}

export function RecordActivities({ accountId, enquiryId, opportunityId }: { accountId: string; enquiryId?: string; opportunityId?: string }) {
  return <ActivityHistory accountId={accountId} enquiryId={enquiryId} opportunityId={opportunityId} />;
}

export { OpportunitiesPage, OpportunityForm, OpportunityDetail, QuotationsPage, QuotationForm, QuotationDetail, TasksPage, TaskForm, TaskDetail } from './SalesScreens';
export { ComplaintsPage, ComplaintDetail } from './ServiceScreens';
export { ReportsHub as ReportsPage } from '../reports/ReportsHub';
