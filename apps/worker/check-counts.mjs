import { readFileSync } from 'node:fs';

const admin = JSON.parse(readFileSync(new URL('../api/.dev-credentials.json', import.meta.url), 'utf8')).accounts
  .find((account) => account.email === 'admin@swayam.com');
const login = await fetch('https://crm-api.swayam-developer1.workers.dev/api/auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'https://crm-app-f28.pages.dev' },
  body: JSON.stringify({ email: admin.email, password: admin.password })
});
const loginBody = await login.json();
const token = loginBody.data && loginBody.data.token;
if (!token) {
  console.log(JSON.stringify({ login: login.status, message: loginBody.message }));
  process.exit(1);
}
async function total(path) {
  const response = await fetch(`https://crm-api.swayam-developer1.workers.dev/api/${path}?page=1&pageSize=1`, {
    headers: { authorization: `Bearer ${token}`, origin: 'https://crm-app-f28.pages.dev' }
  });
  const body = await response.json();
  return { status: response.status, total: body.pagination ? body.pagination.total : null, message: body.message };
}
console.log(JSON.stringify({
  accounts: await total('accounts'),
  contacts: await total('contacts'),
  enquiries: await total('enquiries')
}));
