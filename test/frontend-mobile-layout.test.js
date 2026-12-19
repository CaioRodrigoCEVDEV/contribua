import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css);
  return match ? match[1] : "";
}

test("topbar cabe na largura do celular sem alargar o viewport", async () => {
  // O conteúdo fixo da topbar (marca + ações) já precisou de ~420px e fez
  // celulares abrirem modais maiores que a tela. O nome da marca some no
  // celular e a marca pode encolher; as ações continuam inteiras.
  for (const file of ["dashboard.html", "buffet-admin.html"]) {
    const html = await readFile(join(root, "public", file), "utf8");
    assert.match(html, /<span class="brand-name">CONTRIBUA<\/span>/, file);
  }

  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(ruleBody(css, ".topbar .brand"), /min-width:\s*0/);
  assert.match(ruleBody(css, ".topbar .brand svg"), /flex-shrink:\s*0/);
  assert.match(ruleBody(css, ".topbar .brand-name"), /white-space:\s*nowrap/);

  const mobile = css.slice(css.indexOf("@media (max-width: 560px)"));
  assert.match(mobile, /\.topbar\s*\{[^}]*gap:\s*8px/);
  assert.match(mobile, /\.topbar \.brand-name\s*\{[^}]*display:\s*none/);
  assert.match(mobile, /\.topbar \.actions\s*\{[^}]*gap:\s*6px/);
});

test("cards não estouram a largura de um celular de 320px", async () => {
  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(
    ruleBody(css, ".cards"),
    /minmax\(min\(100%,\s*300px\),\s*1fr\)/
  );
});

test("todo modal limita a altura e rola por dentro", async () => {
  const css = await readFile(join(root, "public", "platform.css"), "utf8");

  const overlay = ruleBody(css, ".modal-overlay");
  assert.match(overlay, /position:\s*fixed/);
  assert.match(overlay, /overflow-y:\s*auto/);
  assert.match(overlay, /overscroll-behavior:\s*contain/);
  assert.match(overlay, /env\(safe-area-inset-bottom/);

  const modal = ruleBody(css, ".modal");
  assert.match(modal, /min-width:\s*0/);
  assert.match(modal, /max-height:\s*calc\(100dvh - 40px\)/);
  assert.match(modal, /overflow-y:\s*auto/);
  assert.match(modal, /overscroll-behavior:\s*contain/);

  assert.match(ruleBody(css, ".modal-wide"), /max-width:\s*480px/);
});

test("no celular o modal vira folha presa na base da tela", async () => {
  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  const mobile = css.slice(css.indexOf("@media (max-width: 520px)"));

  assert.match(mobile, /\.modal-overlay\s*\{[^}]*align-items:\s*flex-end/);
  assert.match(mobile, /\.modal-overlay\s*\{[^}]*padding:\s*0/);
  assert.match(mobile, /\.modal,\s*\.modal-wide\s*\{[^}]*max-height:\s*88dvh/);
  assert.match(mobile, /\.modal,\s*\.modal-wide\s*\{[^}]*border-radius:\s*20px 20px 0 0/);
  assert.match(mobile, /animation-name:\s*modal-sheet/);
  assert.match(mobile, /\.modal-actions,[\s\S]*?flex-direction:\s*column/);
  assert.match(mobile, /\.modal-actions \.btn,[\s\S]*?width:\s*100%;\s*min-height:\s*44px;\s*flex:\s*0 0 auto/);
});

test("a mensagem do WhatsApp usa o modal padrão e seguro", async () => {
  const js = await readFile(join(root, "public", "dashboard.js"), "utf8");
  assert.match(js, /overlay\.className = "modal-overlay"/);
  assert.match(js, /class="modal modal-wide"/);
});

test("o editor de gerenciamento abre em tela cheia no desktop e no celular", async () => {
  const css = await readFile(join(root, "public", "platform.css"), "utf8");

  const editor = ruleBody(css, ".editor");
  assert.match(editor, /position:\s*fixed/);
  assert.match(editor, /align-items:\s*stretch/);
  assert.match(editor, /justify-content:\s*stretch/);
  assert.match(editor, /padding:\s*0/);

  const panel = ruleBody(css, ".editor-panel");
  assert.match(panel, /max-width:\s*none/);
  assert.match(panel, /height:\s*100%/);
  assert.match(panel, /max-height:\s*none/);
  assert.match(panel, /border-radius:\s*0/);

  assert.match(ruleBody(css, ".editor-body > .form-section"), /max-width:\s*1440px/);
  assert.match(ruleBody(css, ".form-section"), /border-radius:\s*18px/);
});

test("a seção de notificações oferece etapas opcionais e prévia rolável", async () => {
  const html = await readFile(join(root, "public", "dashboard.html"), "utf8");
  assert.match(html, /id="notif-stages"/);
  assert.match(html, /id="notif-preview-list"/);

  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(ruleBody(css, ".preview-item pre"), /white-space:\s*pre-wrap/);
  assert.match(ruleBody(css, ".preview-item pre"), /overflow-wrap:\s*anywhere/);
  assert.match(ruleBody(css, ".preview-item summary > span:first-child"), /min-width:\s*0/);
});

test("o modal de recálculo usa o padrão e cabe nas larguras de celular", async () => {
  const js = await readFile(join(root, "public", "dashboard.js"), "utf8");
  assert.match(js, /function openRecalcModal/);
  assert.match(js, /const overlay = buildModal\(`/);
  assert.match(js, /modal\.classList\.add\("modal-recalc"\)/);
  assert.match(js, /id="recalc-feedback" role="status" aria-live="polite"/);
  assert.match(js, /<th scope="col">Participante<\/th><th scope="col">Já pagou<\/th><th scope="col">Falta pagar<\/th>/);

  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(ruleBody(css, ".modal.modal-recalc"), /max-width:\s*760px/);
  assert.match(ruleBody(css, ".recalc-entry"), /flex-wrap:\s*wrap/);
  assert.match(ruleBody(css, ".recalc-entry"), /min-width:\s*0/);
  assert.match(ruleBody(css, ".recalc-entry-copy"), /min-width:\s*0/);
  assert.match(ruleBody(css, ".recalc-entry-copy small"), /overflow-wrap:\s*anywhere/);
  assert.match(ruleBody(css, ".recalc-table-wrap"), /max-width:\s*100%/);
  assert.match(ruleBody(css, ".recalc-table-wrap"), /overflow-x:\s*auto/);
  assert.match(ruleBody(css, ".recalc-table"), /table-layout:\s*fixed/);
  assert.match(ruleBody(css, ".recalc-table th, .recalc-table td"), /min-width:\s*0/);
  assert.match(ruleBody(css, ".recalc-table th, .recalc-table td"), /overflow-wrap:\s*anywhere/);
  assert.match(ruleBody(css, ".recalc-history-metrics div"), /min-width:\s*0/);
  assert.match(ruleBody(css, ".recalc-history-item"), /min-width:\s*0/);
  assert.match(ruleBody(css, ".recalc-history-tags"), /min-width:\s*0/);
  assert.match(ruleBody(css, ".recalc-history-tags"), /flex-wrap:\s*wrap/);
  assert.match(ruleBody(css, ".recalc-rollback-btn"), /flex:\s*0 0 auto/);

  const mobile560 = css.slice(css.indexOf("@media (max-width: 560px)"));
  assert.match(mobile560, /\.recalc-entry \.btn\s*\{[^}]*width:\s*100%/);
  assert.match(mobile560, /\.recalc-history-tags\s*\{[^}]*width:\s*100%/);
  assert.match(mobile560, /\.recalc-rollback-btn\s*\{[^}]*width:\s*100%/);
  assert.match(mobile560, /\.recalc-rollback-btn\s*\{[^}]*min-height:\s*44px/);
  assert.match(mobile560, /\.recalc-history-metrics\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\)/);

  const mobile520 = css.slice(css.indexOf("@media (max-width: 520px)"));
  assert.match(mobile520, /\.recalc-actions\s*\{[^}]*flex-direction:\s*column/);
  assert.match(mobile520, /\.recalc-actions \.btn\s*\{[^}]*width:\s*100%/);
  assert.match(mobile520, /\.recalc-actions \.btn\s*\{[^}]*min-height:\s*44px/);
  // O modal de recálculo herda o limite móvel de 88dvh sem largura fixa.
  assert.doesNotMatch(ruleBody(css, ".modal.modal-recalc"), /(?:^|[;\s])width:\s*\d+px/);
});
