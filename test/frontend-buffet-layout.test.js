import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  return match ? match[1] : "";
}

test("tiles do buffet não deixam o nome do grupo extrapolar o card", async () => {
  const css = await readFile(join(root, "public", "poster.css"), "utf8");

  const tile = ruleBody(css, ".buffet-group-tile");
  assert.match(tile, /min-width:\s*0/);
  assert.match(tile, /display:\s*flex/);

  const copy = ruleBody(css, ".buffet-tile-copy");
  assert.match(copy, /min-width:\s*0/);
  assert.match(copy, /flex:\s*1 1 auto/);

  const label = ruleBody(css, ".buffet-tile-label");
  assert.match(label, /overflow-wrap:\s*anywhere/);
  assert.match(label, /word-break:\s*break-word/);

  const arrow = ruleBody(css, ".buffet-tile-arrow");
  assert.match(arrow, /flex-shrink:\s*0/);
});

test("tiles do buffet viram uma coluna no celular", async () => {
  const css = await readFile(join(root, "public", "poster.css"), "utf8");

  assert.match(css, /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.buffet-tile-label\s*\{[^}]*white-space:\s*normal/);
  assert.match(css, /@media\s*\(max-width:\s*560px\)\s*\{[\s\S]*?\.buffet-group-grid\s*\{[^}]*grid-template-columns:\s*1fr/);
  assert.match(css, /@media\s*\(max-width:\s*560px\)\s*\{[\s\S]*?\.buffet-group-tile:last-child:nth-child\(odd\)\s*\{[^}]*grid-column:\s*auto/);
});

test("índice da página do buffet também não estoura no celular", async () => {
  const css = await readFile(join(root, "public", "buffet-page.css"), "utf8");
  const js = await readFile(join(root, "public", "buffet-page.js"), "utf8");

  assert.match(css, /@media\s*\(max-width:\s*560px\)\s*\{[\s\S]*?\.buffet-index\s*\{[^}]*grid-template-columns:\s*1fr/);
  assert.match(css, /@media\s*\(max-width:\s*560px\)\s*\{[\s\S]*?\.buffet-index\s+\.buffet-group-tile:last-child:nth-child\(odd\)\s*\{[^}]*grid-column:\s*auto/);

  assert.match(js, /buffet-group-tile/);
  assert.match(js, /buffet-tile-copy/);
  assert.match(js, /buffet-tile-label/);
});

test("participantes ficam legíveis no card escuro do mobile", async () => {
  const css = await readFile(join(root, "public", "poster.css"), "utf8");

  assert.match(css, /@media\s*\(max-width:\s*820px\)\s*\{[\s\S]*?\[data-theme="dark"\]\s+\.payment-section\s+tbody\s+tr,/);
  assert.match(css, /\[data-theme="dark"\]\s+\.payment-section\s+tbody\s+tr,[\s\S]*?background:\s*#1b2a24/);
  assert.match(css, /\[data-theme="dark"\]\s+\.payment-section\s+tbody\s+td::before\s*\{[^}]*color:\s*#9fb2a9/);
  assert.match(css, /\[data-theme="dark"\]\s+\.payment-section\s+\.summary\s+\.mini-icon\s+svg\s*\{[^}]*stroke:\s*#eef6f2/);
});

test("buffet é a última seção, depois de pagamentos", async () => {
  const html = await readFile(join(root, "public", "poster.html"), "utf8");

  const payment = html.indexOf('id="payment-section"');
  const buffet = html.indexOf('id="buffet"');
  assert.ok(payment > -1, "a página pública precisa ter a seção de pagamentos");
  assert.ok(buffet > -1, "a página pública precisa ter a seção do buffet");
  assert.ok(
    buffet > payment,
    "a seção do buffet deve vir depois da seção de pagamentos"
  );

  // A seção do buffet deve ser a última seção de conteúdo antes dos overlays.
  const lightbox = html.indexOf('id="lightbox"');
  assert.ok(lightbox > buffet, "o buffet deve ficar antes do lightbox");
  assert.doesNotMatch(html.slice(buffet, lightbox), /<section\b/);
});

test("local e pagamentos usam o mesmo card sutil do buffet", async () => {
  const html = await readFile(join(root, "public", "poster.html"), "utf8");
  const css = await readFile(join(root, "public", "poster.css"), "utf8");

  assert.match(html, /page-section-card place-card/);
  assert.match(html, /page-section-card payment-card/);
  assert.match(html, /id="place-title"/);
  assert.match(html, /id="payment-dashboard-slot"/);

  assert.match(css, /\.buffet-summary-card,\s*\.page-section-card\s*\{/);
  assert.match(css, /\[data-theme="dark"\] \.payment-section \.table-wrap/);
  assert.match(css, /\[data-theme="dark"\] \.payment-section \.card/);
});

test("pagamentos mantém um respiro abaixo do cabeçalho no desktop e no celular", async () => {
  const css = await readFile(join(root, "public", "poster.css"), "utf8");
  assert.match(css, /\.payment-section\s*\{[^}]*padding:\s*28px 18px 64px/);
  assert.match(
    css,
    /@media\s*\(max-width:\s*820px\)\s*\{[\s\S]*?\.payment-section\s*\{[^}]*padding:\s*20px 12px 84px/
  );
});

test("hero da contribuição ocupa toda a largura da tela", async () => {
  const css = await readFile(join(root, "public", "poster.css"), "utf8");
  const js = await readFile(join(root, "public", "poster.js"), "utf8");

  const hero = ruleBody(css, ".poster.poster-hero");
  assert.match(hero, /position:\s*static/);
  assert.match(hero, /width:\s*100%/);
  assert.match(hero, /border:\s*0/);

  const content = ruleBody(css, ".poster-hero .hero");
  assert.match(content, /max\(18px,\s*calc\(\(100% - 1400px\) \/ 2\)\)/);

  assert.match(js, /poster\.classList\.contains\("poster-hero"\)/);
});

test("nomes longos de itens não vazam dos cards", async () => {
  const poster = await readFile(join(root, "public", "poster.css"), "utf8");
  const platform = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(poster, /\.buffet-title-row h3\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(platform, /\.buffet-admin-head strong\s*\{[^}]*overflow-wrap:\s*anywhere/);
});

test("modal de cancelar reserva fica sobreposto no mobile", async () => {
  const css = await readFile(join(root, "public", "buffet-page.css"), "utf8");
  const overlay = /\.modal-overlay\s*\{([^}]*)\}/.exec(css);
  assert.ok(overlay, "a página do buffet precisa estilizar o modal do App.confirm");
  assert.match(overlay[1], /position:\s*fixed/);
  assert.match(overlay[1], /inset:\s*0/);
  assert.match(css, /\.modal-overlay\s+\.modal\s*\{[^}]*max-height:/);
  assert.match(
    css,
    /@media\s*\(max-width:\s*520px\)\s*\{[\s\S]*?\.modal-actions\s*\{[^}]*flex-direction:\s*column-reverse/
  );
  assert.match(css, /\.modal-actions\s+\.btn-danger-solid\s*\{/);

  const common = await readFile(join(root, "public", "common.js"), "utf8");
  assert.match(common, /document\.body\.style\.overflow = "hidden"/);
  assert.match(common, /document\.body\.style\.overflow = previousOverflow/);
});
