import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../core/store.mjs";
import { Runtime } from "../core/runtime.mjs";

// Sugestões de um cliente (dez/2026): texto editado precisa chegar na arte e trocar de estilo não pode perder as artes.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH7sAAAAASUVORK5CYII=", "base64");
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pacto-melhorias-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return new Store(root).init();
}
const settle = async (runtime) => { for (let i = 0; i < 200 && runtime.job; i++) await new Promise((r) => setTimeout(r, 5)); };
const knowledge = { method: "Método", lessons: [] };
const slides = [{ id: "one", title: "Capa antiga", body: "", visual: "v" }, { id: "two", title: "Card dois", body: "Texto", visual: "v" }];

test("voltar para um estilo devolve as artes já feitas; card com texto mudado volta para atualizar", async (t) => {
  const store = await fixture(t);
  const p = await store.createProject({ title: "A", brief: "B" });
  await store.saveProject({ id: p.id, slides });
  await store.update(p.id, { textApproved: true, styleVariant: 0 });
  await store.addImage(p.id, "one", png);
  const done = await store.addImage(p.id, "two", png);
  const art = done.slides.map((s) => s.image);

  const white = await store.saveProject({ id: p.id, style: "texto" });
  assert.ok(white.slides.every((s) => !s.image), "o estilo novo começa sem artes");
  assert.equal(white.looks.ia.slides.length, 2);

  // Edita o card 2 enquanto está no texto branco.
  await store.saveProject({ id: p.id, slides: white.slides.map((s) => (s.id === "two" ? { ...s, title: "Card dois novo" } : s)) });
  const back = await store.saveProject({ id: p.id, style: "ia" });
  assert.deepEqual(back.slides.map((s) => s.image), art, "as artes com IA voltam");
  assert.equal(back.slides[0].state, "complete");
  assert.equal(back.slides[1].state, "outdated", "o card editado fica para atualizar");
  assert.equal(back.status, "ready");
  assert.equal(back.looks.ia, undefined);
  assert.equal(store.state().projects[0].looks.ia, undefined);

  // E o texto branco, que não tinha artes, continua vazio.
  const again = await store.saveProject({ id: p.id, style: "texto" });
  assert.ok(again.slides.every((s) => !s.image));
});

test("capa escolhida de uma opção feita antes da edição do texto entra para atualizar", async (t) => {
  const store = await fixture(t);
  const p = await store.createProject({ title: "A", brief: "B" });
  await store.saveProject({ id: p.id, slides });
  await store.update(p.id, { textApproved: true });
  const withOptions = await store.addCoverOption(p.id, png);
  const current = store.get(p.id);
  await store.saveProject({ id: p.id, slides: current.slides.map((s) => (s.id === "one" ? { ...s, title: "Capa nova" } : s)) });
  const chosen = await store.chooseCover(p.id, withOptions.coverOptions[0].id);
  assert.ok(chosen.slides[0].image);
  assert.equal(chosen.slides[0].state, "outdated");

  // Sem edição, a capa escolhida já vale.
  const fresh = await store.addCoverOption(p.id, png);
  const ok = await store.chooseCover(p.id, fresh.coverOptions.at(-1).id);
  assert.equal(ok.slides[0].state, "complete");
});

test("ao atualizar um card editado, a arte com IA recebe o texto novo e o aviso de ignorar o texto antigo da imagem", async (t) => {
  const store = await fixture(t);
  const p = await store.createProject({ title: "A", brief: "B" });
  await store.saveProject({ id: p.id, slides });
  await store.update(p.id, { textApproved: true });
  await store.addImage(p.id, "one", png);
  const done = await store.addImage(p.id, "two", png);
  await store.saveProject({ id: p.id, slides: done.slides.map((s) => (s.id === "two" ? { ...s, title: "Título que eu escrevi" } : s)) });
  const calls = [];
  const runtime = new Runtime({ store, knowledge, codex: { status: { account: { connected: true } }, run: async (o) => { if (o.textOnly) return { text: '{"cards":[]}' }; calls.push(o); return { images: [png] }; }, cancel: async () => {} } });
  await runtime.request("generateSlides", { id: p.id });
  await settle(runtime);
  assert.equal(calls.length, 1, "só o card editado é refeito");
  assert.match(calls[0].prompt, /Título: Título que eu escrevi/);
  assert.match(calls[0].prompt, /TEXTO EDITADO PELO USUÁRIO/);
  assert.equal(store.get(p.id).slides[1].state, "complete");

  // Correção visual sem mudar o texto não leva o aviso.
  await runtime.request("generateSlides", { id: p.id, slideId: "two", fix: { problems: [], note: "mais contraste" } });
  await settle(runtime);
  assert.doesNotMatch(calls[1].prompt, /TEXTO EDITADO PELO USUÁRIO/);
});

test("sugerir melhoria abre só o WhatsApp do suporte, com a versão do app, mesmo sem licença", async (t) => {
  const store = await fixture(t);
  const opened = [];
  const runtime = new Runtime({ store, knowledge, codex: { status: { account: { connected: false } }, run: async () => ({}), cancel: async () => {} }, dialogs: { openSupport: async (url) => opened.push(url), appInfo: () => ({ version: "9.9.9" }) } });
  runtime.licenseGate = async () => true;
  assert.deepEqual(await runtime.request("suggestImprovement"), { ok: true });
  const url = new URL(opened[0]);
  assert.equal(url.hostname, "wa.me");
  assert.equal(url.pathname, "/5541992636749");
  assert.match(url.searchParams.get("text"), /^Sugestão de melhoria para o Carrossell \(versão 9\.9\.9\):/);
});

test("a janela do app libera todas as ações do runtime (o gateway da 1.15.7 ficou de fora)", async () => {
  const { readFile } = await import("node:fs/promises");
  const { ACTIONS } = await import("../core/runtime.mjs");
  const preload = await readFile(join(process.cwd(), "electron", "preload.cjs"), "utf8");
  const allowed = new Set(JSON.parse(preload.match(/const actions=new Set\((\[[^\]]*\])\)/)[1].replace(/'/g, '"')));
  assert.deepEqual(ACTIONS.filter((a) => !allowed.has(a)), []);
});
