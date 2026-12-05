import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

test("exibe barra de progresso acessível no resumo público", async () => {
  const html = await readFile(join(root, "public", "poster.html"), "utf8");
  assert.match(html, /id="progress-track"/);
  assert.match(html, /id="progress-fill"/);
  assert.match(html, /role="progressbar"/);
  assert.match(html, /aria-valuenow="0"/);

  const js = await readFile(join(root, "public", "poster.js"), "utf8");
  assert.match(js, /progressFill\.style\.width = `\$\{progress\}%`/);
  assert.match(js, /setAttribute\("aria-valuenow", String\(progress\)\)/);
  assert.match(js, /progressWrap\.classList\.toggle\("is-complete"/);

  const css = await readFile(join(root, "public", "poster.css"), "utf8");
  assert.match(css, /\.progress-track\s*\{/);
  assert.match(css, /\.progress-fill\s*\{/);
});

test("indicadores do resumo filtram a tabela de participantes", async () => {
  const html = await readFile(join(root, "public", "poster.html"), "utf8");
  for (const filter of ["active", "withdrawn", "withdrawn_paid", "active_paid", "active_pending", "paid_all", "all"]) {
    assert.match(html, new RegExp(`data-filter="${filter}"`), filter);
  }
  assert.match(html, /id="withdrawn-paid-count"/);
  assert.match(html, /id="paid-all-count"/);
  assert.match(html, /aria-pressed="true"[^>]*><span[^>]*>[\s\S]*?Total cadastrado/);
  assert.match(html, /id="participants-empty"/);
  assert.match(html, /Nenhum participante encontrado para este filtro/);
  assert.match(html, /<script src="\/poster-filters\.js"><\/script>/);

  const js = await readFile(join(root, "public", "poster.js"), "utf8");
  assert.match(js, /ContribuaPosterFilters\.filterParticipants/);
  assert.match(js, /function renderTable\(\)/);
  assert.match(js, /function setFilter\(filter\)/);
  assert.match(js, /button\.addEventListener\("click", \(\) => setFilter\(button\.dataset\.filter\)\)/);
  assert.match(js, /button\.setAttribute\("aria-pressed", String\(selected\)\)/);
  assert.match(js, /participantsEmpty\.hidden = visible\.length !== 0/);
  assert.match(js, /setText\("withdrawn-paid-count"/);
  assert.match(js, /setText\("paid-all-count"/);

  const filters = await readFile(join(root, "public", "poster-filters.js"), "utf8");
  assert.match(filters, /FILTER_WITHDRAWN_PAID/);
  assert.match(filters, /FILTER_PAID_ALL/);
  assert.match(filters, /participation_status === "withdrawn"/);
  assert.match(filters, /filterParticipants/);
  assert.match(filters, /list\.filter/);

  const css = await readFile(join(root, "public", "poster.css"), "utf8");
  assert.match(css, /\.summary-filter\s*\{[^}]*cursor:\s*pointer/);
  assert.match(css, /\.summary-filter\[aria-pressed="true"\]/);
  assert.match(css, /\.table-empty\s*\{/);
  assert.match(css, /\[data-theme="dark"\][^{]*\.summary-filter\[aria-pressed="true"\]/);
});
