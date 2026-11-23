import { query } from '../../config/database';

export async function getAllPermissions() {
  const res = await query(
    `SELECT p.id, p.code, p.module, p.action, p.description,
            r.code AS role_code, rp.scope
     FROM permissions p
     LEFT JOIN role_permissions rp ON rp.permission_id = p.id
     LEFT JOIN roles r ON r.id = rp.role_id
     ORDER BY p.module ASC, p.action ASC, r.code ASC`
  );
  return res.rows;
}
