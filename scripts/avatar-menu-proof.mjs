import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron } from "@playwright/test";
import { createServer } from "vite";

// Prova do menu do avatar em janela estreita (tela vertical no Mac): a barra do topo quebra em
// duas linhas e o menu precisa caber inteiro na janela. Uso: node scripts/avatar-menu-proof.mjs <pasta do app> <saida.png>
const root = resolve(process.argv[2] || ".");
const shot = process.argv[3];
const userData = await mkdtemp(join(tmpdir(), "pacto-avatar-menu-"));
const server = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0, strictPort: false } });
let app;
try {
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}`;
  app = await _electron.launch({ args: ["."], cwd: root, env: { ...process.env, PACTO_USER_DATA: userData, PACTO_DEV_URL: url } });
  const page = await app.firstWindow();
  await page.waitForSelector(".avatar-btn");
  await page.evaluate(() => window.pacto.request("saveProfile", { profile: { brand: "Prova menu", product: "Teste", audience: "Teste" } }));
  await page.reload();
  await page.waitForSelector(".topnav");
  for (let i = 0; i < 3 && (await page.$("dialog[open]")); i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
  await page.evaluate(() => { document.documentElement.dataset.platform = "mac"; });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setMinimumSize(400, 400));
  // Varre larguras e tamanhos de texto: a barra quebra em pontos diferentes conforme a combinação.
  let worst = null, failures = 0;
  for (const zoom of [1, 1.1, 1.15, 1.25]) {
    for (let w = 700; w <= 1500; w += 20) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 900), w);
      await page.evaluate((z) => document.documentElement.style.setProperty("--app-zoom", String(z)), zoom);
      await page.waitForTimeout(60);
      if (!(await page.$(".account-popover"))) await page.click(".avatar-btn");
      const r = await page.evaluate(() => { const b = document.querySelector(".account-popover").getBoundingClientRect(); const t = document.querySelector(".topbar").getBoundingClientRect(); return { left: b.left, right: b.right, vw: document.documentElement.clientWidth, wrapped: t.height > 70 }; });
      // getBoundingClientRect já vem na escala da janela (zoom padronizado do Chromium).
      const left = r.left, right = r.right;
      const bad = left < 0 || right > r.vw + 1;
      if (bad && process.env.VERBOSE) console.log("fora", zoom, w, Math.round(left), Math.round(right), r.vw);
      if (bad) { failures++; if (!worst || left < worst.left) worst = { zoom, w, left: Math.round(left), right: Math.round(right), wrapped: r.wrapped }; }
    }
  }
  // SHOT=largura,zoom fixa a captura numa combinação (para comparar versões no mesmo caso).
  if (process.env.SHOT && shot) { const [w, z] = process.env.SHOT.split(",").map(Number); worst = { ...(worst || {}), w, zoom: z }; }
  if (worst && shot) { await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 900), worst.w); await page.evaluate((z) => document.documentElement.style.setProperty("--app-zoom", String(z)), worst.zoom); await page.waitForTimeout(200); await page.screenshot({ path: shot }); }
  console.log(JSON.stringify({ casos: 4 * 41, fora_da_janela: failures, pior: worst }));
  process.exitCode = failures ? 1 : 0;
} finally {
  await app?.close();
  await server.close();
}
