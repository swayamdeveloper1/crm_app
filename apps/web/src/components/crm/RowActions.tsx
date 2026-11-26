import { Link } from 'react-router-dom';
import { Archive, Eye, Pencil, Trash2 } from 'lucide-react';

export function RowActions({
  viewTo,
  editTo,
  onEdit,
  onDeactivate,
  onDelete,
  deactivateTitle = 'Deactivate',
  deleteTitle = 'Delete'
}: {
  viewTo?: string;
  editTo?: string;
  onEdit?: () => void;
  onDeactivate?: () => void;
  onDelete?: () => void;
  deactivateTitle?: string;
  deleteTitle?: string;
}) {
  if (!viewTo && !editTo && !onEdit && !onDeactivate && !onDelete) return <span className="muted">—</span>;
  return (
    <div className="row-actions">
      {viewTo ? (
        <Link className="icon-btn" to={viewTo} title="View" aria-label="View">
          <Eye size={15} aria-hidden="true" />
        </Link>
      ) : null}
      {editTo ? (
        <Link className="icon-btn" to={editTo} title="Edit" aria-label="Edit">
          <Pencil size={15} aria-hidden="true" />
        </Link>
      ) : null}
      {onEdit ? (
        <button className="icon-btn" type="button" title="Edit" aria-label="Edit" onClick={onEdit}>
          <Pencil size={15} aria-hidden="true" />
        </button>
      ) : null}
      {onDeactivate ? (
        <button className="icon-btn danger" type="button" title={deactivateTitle} aria-label={deactivateTitle} onClick={onDeactivate}>
          <Archive size={15} aria-hidden="true" />
        </button>
      ) : null}
      {onDelete ? (
        <button className="icon-btn danger" type="button" title={deleteTitle} aria-label={deleteTitle} onClick={onDelete}>
          <Trash2 size={15} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
