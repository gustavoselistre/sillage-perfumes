// POST /api/admin/import { products: [...] }: carga inicial do banco com o PRODUCTS de js/data.js.
// O painel chama sozinho no primeiro login. Só funciona com o banco vazio, para nunca sobrescrever edições.
// POST /api/admin/import { products: [...], append: true }: adiciona as novidades (NEW_PRODUCTS de js/data.js)
// no topo da vitrine. Produtos com um código que já existe no banco são ignorados, nunca sobrescritos.
import { json, fail, readJson } from "../../_lib/http.js";
import { clean, SLUG } from "../../_lib/products.js";

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  const append = Boolean(body && body.append === true);
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM products").first();
  if (n > 0 && !append) return fail(409, "O banco já tem produtos.");

  const list = body && Array.isArray(body.products) ? body.products : [];
  const rows = [];
  for (const p of list) {
    const { data, error } = clean(p);
    if (error || !SLUG.test(p.id) || p.id.length > 80) return fail(400, `Produto inválido: ${p && p.id} (${error || "código"})`);
    rows.push([p.id, data]);
  }
  if (!rows.length) return fail(400, "Lista vazia.");

  if (append) {
    // Os novos entram acima do primeiro da vitrine, na ordem da lista.
    const { results } = await env.DB.prepare("SELECT id FROM products").all();
    const have = new Set(results.map((r) => r.id));
    const fresh = rows.filter(([id]) => !have.has(id));
    if (!fresh.length) return json({ imported: 0 });
    const { top } = await env.DB.prepare("SELECT COALESCE(MIN(position), 0) AS top FROM products").first();
    // OR IGNORE: se outra aba do painel adicionou o mesmo produto ao mesmo tempo, ele é pulado sem erro.
    const stmt = env.DB.prepare("INSERT OR IGNORE INTO products (id, position, data) VALUES (?1, ?2, ?3)");
    const done = await env.DB.batch(fresh.map(([id, data], i) => stmt.bind(id, top - fresh.length + i, JSON.stringify(data))));
    const imported = done.reduce((sum, r) => sum + ((r.meta && r.meta.changes) || 0), 0);
    return json({ imported }, imported ? 201 : 200);
  }

  const stmt = env.DB.prepare("INSERT INTO products (id, position, data) VALUES (?1, ?2, ?3)");
  await env.DB.batch(rows.map(([id, data], i) => stmt.bind(id, i, JSON.stringify(data))));
  return json({ imported: rows.length }, 201);
}
