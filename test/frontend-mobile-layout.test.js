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

test("o toggle de restante pago cabe no painel e no pôster em telas pequenas", async () => {
  const platform = await readFile(join(root, "public", "platform.css"), "utf8");
  // No desktop a grade ganha uma coluna extra sem tirar espaço das demais.
  assert.match(
    platform,
    /\.participants\.has-recalc \.participants-head,\s*\.participants\.has-recalc \.participant-row\s*\{[^}]*grid-template-columns:\s*28px minmax\(0, 1\.2fr\) minmax\(0, 1\.1fr\) 60px 92px 78px 96px 30px/
  );
  const remainingToggle = ruleBody(platform, ".remaining-toggle");
  assert.match(remainingToggle, /min-width:\s*0/);
  assert.match(remainingToggle, /max-width:\s*100%/);
  assert.match(remainingToggle, /white-space:\s*normal/);
  assert.match(ruleBody(platform, ".remaining-cell"), /min-width:\s*0/);
  assert.match(ruleBody(platform, ".remaining-cell"), /flex-direction:\s*column/);
  assert.match(ruleBody(platform, ".remaining-cell"), /gap:\s*4px/);
  assert.match(ruleBody(platform, ".remaining-amount"), /white-space:\s*nowrap/);
  assert.match(platform, /\.remaining-cell\.is-paid \.remaining-amount\s*\{[^}]*color:\s*var\(--pill-ok-text\)/);
  assert.match(platform, /\.remaining-toggle\.pending\s*\{[^}]*background:\s*var\(--danger-bg\)/);
  assert.match(platform, /\.remaining-toggle\.paid\s*\{[^}]*background:\s*var\(--pill-ok-bg\)/);
  assert.match(ruleBody(platform, ".subtotal-cell"), /min-width:\s*0/);
  assert.match(ruleBody(platform, ".subtotal-cell"), /max-width:\s*100%/);
  assert.match(platform, /\.subtotal-cell\.is-paid\s*\{[^}]*color:\s*var\(--pill-ok-text\)/);
  assert.match(platform, /\.participants\.has-recalc \.remaining-toggle\s*\{[^}]*white-space:\s*nowrap/);

  const mobile = platform.slice(platform.indexOf("@media (max-width: 560px)"));
  assert.match(
    mobile,
    /\.participants\.has-recalc \.participant-row\s*\{[\s\S]*?grid-template-columns:\s*24px minmax\(0, 1fr\) 58px 30px[\s\S]*?grid-template-areas:\s*"idx name paid del" "idx note note note" "idx remaining remaining remaining" "idx subtotal subtotal subtotal" "idx participation participation participation"/
  );
  assert.match(
    mobile,
    /\.participant-row \.remaining-toggle\s*\{[^}]*grid-area:\s*remaining/
  );
  assert.match(
    mobile,
    /\.participant-row \.remaining-static,\s*\.participant-row \.remaining-toggle\s*\{[^}]*justify-self:\s*start/
  );
  assert.match(
    mobile,
    /\.participant-row \.subtotal-cell\s*\{[^}]*grid-area:\s*subtotal[^}]*justify-self:\s*start/
  );

  const poster = await readFile(join(root, "public", "poster.css"), "utf8");
  const posterCell = ruleBody(poster, ".remaining-cell");
  assert.match(posterCell, /min-width:\s*0/);
  assert.match(posterCell, /max-width:\s*100%/);
  assert.match(ruleBody(poster, ".remaining-toggle"), /max-width:\s*100%/);
  assert.match(ruleBody(poster, ".remaining-toggle"), /min-height:\s*30px/);
  assert.match(ruleBody(poster, ".remaining-toggle"), /white-space:\s*normal/);
  assert.match(poster, /\.remaining-toggle:disabled,\s*\.remaining-tag\s*\{[^}]*cursor:\s*default/);
  assert.match(poster, /\.remaining-toggle\.pending::before\s*\{[^}]*border-radius:\s*50%/);
  assert.match(poster, /\.remaining-toggle\.paid::before\s*\{[^}]*content:\s*"✓"/);
  assert.match(ruleBody(poster, ".amount-cell"), /flex-direction:\s*column/);
  assert.match(ruleBody(poster, ".amount-cell"), /align-items:\s*center/);
  assert.match(ruleBody(poster, ".amount-value"), /white-space:\s*nowrap/);

  const subtotalCell = ruleBody(poster, ".subtotal-cell");
  assert.match(poster, /\.recalc-subtotal-col\s*\{[^}]*min-width:\s*140px/);
  assert.match(
    poster,
    /td:nth-child\(5\)\s*\{[^}]*text-align:\s*center[^}]*white-space:\s*nowrap[^}]*font-weight:\s*800/
  );
  assert.match(poster, /td:nth-child\(5\)\.is-paid\s*\{[^}]*color:\s*#087b49/);

  const mobilePoster = poster.slice(poster.indexOf("@media (max-width: 820px)"));
  assert.match(
    mobilePoster,
    /tbody td:nth-child\(3\) \.amount-cell\s*\{[^}]*align-items:\s*flex-end/
  );
  assert.match(
    mobilePoster,
    /tbody td:nth-child\(4\)\s*\{[^}]*min-width:\s*0[^}]*white-space:\s*normal/
  );
  assert.match(
    mobilePoster,
    /tbody td:nth-child\(5\)\s*\{[^}]*min-width:\s*0[^}]*white-space:\s*normal/
  );
  assert.match(
    mobilePoster,
    /tbody td:nth-child\(7\)\s*\{[^}]*align-items:\s*flex-start/
  );
  assert.match(
    mobilePoster,
    /tbody td:nth-child\(4\) \.remaining-cell\s*\{[^}]*align-items:\s*flex-end[^}]*max-width:\s*100%/
  );
  // O cartão móvel permite quebrar o botão em vez de empurrar a largura da tela.
  assert.match(mobilePoster, /tbody td\s*\{[^}]*flex-wrap:\s*wrap[^}]*min-width:\s*0/);
});

test("o filtro de tabelas do painel cabe em telas de 320px", async () => {
  const html = await readFile(join(root, "public", "dashboard.html"), "utf8");
  assert.match(html, /id="tables-filter"/);
  assert.match(html, /<option value="active" selected>Em andamento<\/option>/);
  assert.match(html, /<option value="all">Todas<\/option>/);
  const css = await readFile(join(root, "public", "platform.css"), "utf8");
  assert.match(ruleBody(css, ".page-head-actions"), /flex-wrap:\s*wrap/);
  assert.match(ruleBody(css, ".table-filter"), /min-width:\s*0/);
  assert.match(ruleBody(css, ".table-filter select"), /min-width:\s*0/);
  assert.match(ruleBody(css, ".table-card .actions .btn-wide"), /grid-column:\s*1 \/ -1/);
  const mobile = css.slice(css.indexOf("@media (max-width: 560px)"));
  assert.match(mobile, /\.page-head-actions\s*\{[^}]*width:\s*100%/);
  assert.match(mobile, /\.table-filter\s*\{[^}]*flex:\s*1 1 160px/);
});
