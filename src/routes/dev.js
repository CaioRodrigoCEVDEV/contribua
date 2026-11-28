import { Router } from "express";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "..", "..", "public");

/*
 * Harness de pior caso (break-ui). Montado apenas fora de produção.
 * Serve a página real com o dataset injetado na fronteira do fetch —
 * nenhum markup ou CSS é alterado para produzir a quebra.
 */
const router = Router();

async function sendWithHarness(file, res) {
  const html = await readFile(join(publicDir, file), "utf8");
  const out = html
    .replace('href="platform.css"', 'href="/platform.css"')
    .replace('src="common.js"', 'src="/common.js"')
    .replace('src="buffet-images.js"', 'src="/buffet-images.js"')
    .replace('src="crm-send.js"', 'src="/crm-send.js"')
    .replace('src="dashboard.js"', 'src="/dashboard.js"')
    .replace(
      /(<script src="\/common\.js"><\/script>)/,
      `<script src="/dev/worst-case.js"></script>\n  $1`
    );
  res.type("html").send(out);
}

router.get("/poster", (req, res, next) => {
  sendWithHarness("poster.html", res).catch(next);
});

router.get("/dashboard", (req, res, next) => {
  sendWithHarness("dashboard.html", res).catch(next);
});

router.get("/buffet", (req, res, next) => {
  sendWithHarness("buffet-page.html", res).catch(next);
});

export default router;
