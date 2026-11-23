-- Sales and service users can see only their own team, not every team.
UPDATE role_permissions rp
SET scope = 'OWN'
FROM roles r, permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND r.code IN ('SALES_EXECUTIVE', 'SERVICE_EXECUTIVE')
  AND p.code = 'teams.view'
  AND rp.scope = 'ALL';
