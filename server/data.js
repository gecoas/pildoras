import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const TYPES = { entries: 'content_entries', authors: 'content_authors', categories: 'content_categories' };
const idKeys = ['🔒 Row ID', 'id'];
const getId = row => idKeys.map(key => row?.[key]).find(Boolean) || randomUUID();
const fileNames = { entries: 'Entradas.json', authors: 'Autores.json', categories: 'Categorías.json', site: 'Anyone.json' };

function parseCsv(input) {
  const rows = [];
  let row = [], value = '', quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (char === '"') {
      if (quoted && input[index + 1] === '"') { value += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === ',' && !quoted) { row.push(value); value = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      row.push(value); value = '';
      if (row.some(cell => cell !== '')) rows.push(row);
      row = [];
    } else value += char;
  }
  if (value || row.length) { row.push(value); rows.push(row); }
  return rows;
}

export async function initialData(root = path.resolve('public/data')) {
  const result = {};
  for (const [key, file] of Object.entries(fileNames)) result[key] = JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
  return result;
}

export async function seedIfEmpty(client, root) {
  const data = await initialData(root);
  await client.query('BEGIN');
  try {
    for (const [type, table] of Object.entries(TYPES)) {
      const count = await client.query(`SELECT count(*)::int AS count FROM ${table}`);
      if (!count.rows[0].count) {
        for (const row of data[type]) await client.query(`INSERT INTO ${table} (id, data) VALUES ($1, $2)`, [getId(row), row]);
      }
    }
    const site = await client.query('SELECT 1 FROM site_config WHERE id = 1');
    if (!site.rowCount) await client.query('INSERT INTO site_config (id, data) VALUES (1, $1)', [data.site[0] || {}]);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
}

export async function seedUsersIfMissing(client, csvPath) {
  const csv = await fs.readFile(csvPath, 'utf8');
  const rows = parseCsv(csv.replace(/^\uFEFF/, ''));
  const headers = ['Name', 'Email', 'Photo', 'Role', 'Suscribirme'];
  if (rows.length < 2 || rows[0].join(',') !== headers.join(',')) throw new Error('Cabecera CSV de usuarios no válida');
  for (const row of rows.slice(1)) {
    const user = Object.fromEntries(headers.map((header, index) => [header, row[index] || '']));
    if (!user.Email) continue;
    const role = user.Role.toLowerCase() === 'admin' ? 'admin' : user.Role.toLowerCase() === 'autor' || user.Role.toLowerCase() === 'author' ? 'author' : 'user';
    await client.query(`INSERT INTO users (email, name, photo, role, subscribed) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (email) DO NOTHING`, [user.Email.toLowerCase(), user.Name, user.Photo, role, user.Suscribirme.toLowerCase() === 'true']);
  }
}

export function normalizeRows(rows) { return rows.map(({ id, data }) => ({ ...data, '🔒 Row ID': data['🔒 Row ID'] || id })); }
export { getId };
