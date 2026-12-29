import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

test("mantém o botão e o fluxo original de envio pelo WhatsApp", async () => {
  const dashboard = await readFile(join(root, "public", "dashboard.js"), "utf8");
  assert.match(dashboard, /data-role="whatsapp"/);
  assert.match(dashboard, /const text = textarea\.value;/);
  assert.match(dashboard, /https:\/\/wa\.me\//);
  assert.match(dashboard, /https:\/\/web\.whatsapp\.com\/send/);
  assert.match(dashboard, /data-role="crm"/);
  assert.match(dashboard, /window\.ContribuaCrm\.createSender/);
  assert.match(dashboard, /getImageUrl: \(\) =>/);
  assert.match(dashboard, /confirmSend: \(\) => App\.confirm/);
  assert.match(dashboard, /Deseja realmente enviar esta mensagem ao CRM\?/);
  assert.match(dashboard, /function filterTables/);
  assert.match(dashboard, /tablesFilter === "all"/);
  assert.match(dashboard, /tablesFilterEl\.addEventListener\("change"/);
  assert.match(dashboard, /data-action="complete"/);
  assert.match(dashboard, /data-action="reopen"/);
  assert.match(dashboard, /Concluir tabela/);
  assert.match(dashboard, /Reabrir tabela/);
  assert.match(dashboard, /async function setTableStatus/);
  assert.match(dashboard, /body: \{ event_status: status \}/);
  assert.match(dashboard, /table\.event_status === "completed" \? `<span class="pill gray">Concluída<\/span>`/);
  assert.match(dashboard, /data-role="regenerate"/);
  assert.match(dashboard, /Gerar outra versão/);
  assert.match(dashboard, /id="message-context"/);
  assert.match(dashboard, /context: contextInput\.value\.trim\(\)/);
  assert.match(dashboard, /data-role="generate"/);
  assert.match(dashboard, /presetChips\("period"/);
  assert.match(dashboard, /presetChips\("type"/);
  assert.match(dashboard, /"Manhã"/);
  assert.match(dashboard, /"Aviso"/);
  assert.match(dashboard, /"Atualização"/);
  assert.match(dashboard, /"Curta"/);
  assert.match(dashboard, /key: "participantes", label: "Participantes"/);
  assert.match(dashboard, /function syncParticipantsPeriod/);
  assert.match(dashboard, /state\.type === "participantes"/);
  assert.match(dashboard, /chip\.disabled = disabled/);
  assert.match(dashboard, /period: state\.period/);
  assert.match(dashboard, /type: state\.type/);
  assert.doesNotMatch(dashboard, /if \(event\.target === overlay\) overlay\.remove\(\)/);
});

test("expõe a URL pública da imagem gerada para envio ao CRM", async () => {
  const tables = await readFile(join(root, "src", "routes", "tables.js"), "utf8");
  assert.match(tables, /\/t\/\$\{table\.slug\}\/og-image/);
  assert.match(tables, /image_url: imageUrl/);
});

test("inclui os campos da integração na tela de configurações", async () => {
  const html = await readFile(join(root, "public", "dashboard.html"), "utf8");
  assert.match(html, /name="crm_enabled"/);
  assert.match(html, /name="crm_send_image"/);
  assert.match(html, /name="crm_endpoint_url"/);
  assert.match(html, /name="crm_secret"/);
  assert.match(html, /Integração com CRM/);
  assert.match(html, /<script src="crm-send\.js"><\/script>/);
});

test("adiciona o controlador do CRM ao cache do service worker", async () => {
  const sw = await readFile(join(root, "public", "sw.js"), "utf8");
  assert.match(sw, /"\/crm-send\.js"/);
  assert.match(sw, /contribua-v\d+/);
});
