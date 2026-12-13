import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../core/store.mjs";
import { Runtime } from "../core/runtime.mjs";

// Cliente (dez/2026): o logo estava em Imagens da marca, mas não saía nos cards da Arte com IA, ou saía um logo inventado.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH7sAAAAASUVORK5CYII=", "base64");
const logo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
const knowledge = { method: "Método", lessons: [] };
const settle = async (runtime) => { for (let i = 0; i < 200 && runtime.job; i++) await new Promise((r) => setTimeout(r, 5)); };

async function setup(t, media = {}) {
  const root = await mkdtemp(join(tmpdir(), "pacto-logo-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = await new Store(root).init();
  await store.saveMedia({ addAssets: [{ name: "Logo Coach", dataUrl: logo, kind: "logo" }], ...media });
  const p = await store.createProject({ title: "A", brief: "B" });
  await store.saveProject({ id: p.id, slides: [{ id: "one", title: "Capa", body: "", visual: "v" }, { id: "two", title: "Card dois", body: "Texto", visual: "v" }] });
  await store.update(p.id, { textApproved: true });
  const calls = [], renders = [];
  const runtime = new Runtime({
    store, knowledge,
    codex: { status: { account: { connected: true } }, run: async (o) => { if (o.textOnly) return { text: '{"cards":[]}' }; calls.push(o); return { images: [png] }; }, cancel: async () => {} },
    dialogs: { render: { png: async (html, size) => { renders.push({ html, size }); return png; } } },
  });
  return { store, runtime, p, calls, renders };
}

test("com o logo cadastrado, o app cola o logo oficial no canto de cada card e a IA não desenha logo", async (t) => {
  const { store, runtime, p, calls, renders } = await setup(t);
  assert.equal(store.media().logoOnCards, true, "ligado por padrão");
  await runtime.request("generateCovers", { id: p.id, count: 2 });
  await settle(runtime);
  assert.ok(store.get(p.id).coverOptions.length >= 1, "opções de capa também recebem o logo");
  const covers = calls.length;
  await store.addImage(p.id, "one", png);
  await runtime.request("generateSlides", { id: p.id });
  await settle(runtime);
  assert.equal(calls.length, covers + 1);
  for (const call of calls) {
    assert.match(call.prompt, /LOGO: o aplicativo cola o logo oficial/);
    assert.ok(!JSON.stringify(call).includes(logo.slice(30)), "o logo não vai como referência para a IA redesenhar");
  }
  assert.equal(renders.length, calls.length, "uma colagem por arte gerada");
  assert.ok(renders[0].html.includes(logo), "o arquivo enviado é o que entra no card");
  assert.deepEqual(renders[0].size, { width: 1, height: 1 }, "mantém o tamanho da arte gerada");
  assert.ok(store.get(p.id).slides.every((s) => s.image));
});

test("com a opção desligada, nada é colado e o logo volta a ser só referência", async (t) => {
  const { store, runtime, p, calls, renders } = await setup(t, { logoOnCards: false });
  assert.equal(store.media().logoOnCards, false);
  await runtime.request("generateSlides", { id: p.id, slideId: "two" });
  await settle(runtime);
  assert.equal(renders.length, 0);
  assert.doesNotMatch(calls[0].prompt, /LOGO: o aplicativo cola/);
  assert.ok(JSON.stringify(calls[0]).includes(logo.slice(30)), "o logo segue como referência");
});
