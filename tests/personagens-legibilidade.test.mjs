import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../core/store.mjs";
import { Runtime, VISUAL_FIXES } from "../core/runtime.mjs";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH7sAAAAASUVORK5CYII=", "base64");
const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
const other = `data:image/png;base64,${Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4z8AAAAMBAQAY3Y2wAAAAAElFTkSuQmCC", "base64").toString("base64")}`;
const knowledge = { method: "Método", lessons: [] };

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pacto-personagens-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return new Store(root).init();
}
async function settle(runtime) {
  for (let i = 0; i < 200 && runtime.job; i++) await new Promise((r) => setTimeout(r, 5));
}
const legible = (cards) => ({ text: JSON.stringify({ cards }) });

test("personagens fixos: mascote com imagem, avatar UGC pela foto-âncora, limite de 4 e persona apagada leva o personagem", async (t) => {
  const store = await fixture(t);
  await assert.rejects(store.saveCharacter({ nome: "", descricao: "x" }), /Dê um nome/);
  await assert.rejects(store.saveCharacter({ nome: "Vazio" }), /Descreva o personagem ou envie/);
  const mascote = await store.saveCharacter({ nome: "Dona Fermento", descricao: "pão com lenço vermelho", image: dataUrl });
  assert.equal(mascote.ativo, true);
  const semFoto = await store.savePersona({ nome: "Lia" });
  await assert.rejects(store.saveCharacter({ personaId: semFoto.id }), /foto-âncora/);
  const persona = await store.savePersona({ nome: "Bia", idade: 28, cabelo: "cacheado curto", anchor: other });
  const avatar = await store.saveCharacter({ personaId: persona.id });
  assert.equal(avatar.nome, "Bia");
  assert.equal(avatar.image, "", "o avatar não copia a foto; usa a âncora da persona");
  await assert.rejects(store.saveCharacter({ personaId: persona.id }), /já é um personagem/);
  const cast = store.castForArt();
  assert.deepEqual(cast.map((c) => [c.nome, c.image === dataUrl || c.image === other, c.avatar]), [["Dona Fermento", true, false], ["Bia", true, true]]);
  assert.match(cast[1].descricao, /28 anos.*cacheado curto/);
  await store.saveCharacter({ id: mascote.id, ativo: false });
  assert.deepEqual(store.castForArt().map((c) => c.nome), ["Bia"], "desligado sai das gerações");
  await store.saveCharacter({ nome: "Três", descricao: "x" });
  await store.saveCharacter({ nome: "Quatro", descricao: "x" });
  await assert.rejects(store.saveCharacter({ nome: "Cinco", descricao: "x" }), /até 4/);
  await store.deletePersona(persona.id);
  assert.ok(!store.characters().some((c) => c.nome === "Bia"));
  const reopened = await new Store(store.root).init();
  assert.equal(reopened.characters().find((c) => c.nome === "Dona Fermento").image, dataUrl, "a imagem volta depois de reabrir");
});

test("o plano recebe o elenco e o card que cita o personagem manda a imagem dele como referência", async (t) => {
  const store = await fixture(t);
  await store.saveCharacter({ nome: "Dona Fermento", descricao: "pão com lenço vermelho", image: other });
  const calls = [];
  const runtime = new Runtime({ store, knowledge, codex: { status: { account: { connected: true } }, run: async (o) => { calls.push(o); return o.textOnly ? legible([]) : { images: [png] }; } } });
  const p = await store.createProject({ title: "Pão", brief: "Por que leva 36 horas" });
  assert.match(runtime.context(p.id), /PERSONAGENS FIXOS DA MARCA[\s\S]*Dona Fermento: pão com lenço vermelho/);
  await store.saveProject({ id: p.id, slides: [{ id: "one", title: "36 horas", body: "", visual: "pão" }, { id: "two", title: "Hora zero", body: "", visual: "dona fermento acordando no forno" }, { id: "three", title: "Três ingredientes", body: "", visual: "farinha, água e sal" }] });
  await store.addImage(p.id, "one", png);
  await store.update(p.id, { textApproved: true });
  await runtime.request("generateSlides", { id: p.id });
  await settle(runtime);
  const art = calls.filter((c) => !c.textOnly);
  assert.equal(art.length, 2);
  assert.ok(art[0].references.includes(other), "nome citado sem acento e em minúsculas ainda conta");
  assert.match(art[0].prompt, /personagem fixo da marca "Dona Fermento"/);
  assert.ok(!art[1].prompt.includes("personagem fixo da marca"), "card sem o personagem não leva a imagem dele");
  const ugc = await store.createProject({ title: "UGC", brief: "x", style: "tweet" });
  assert.equal(runtime.castContext(ugc), "", "estilos prontos não recebem o elenco");
});

test("depois da arte com IA, o card com texto difícil de ler fica marcado; arte nova limpa a marca e a falha da conferência não quebra nada", async (t) => {
  const store = await fixture(t);
  const p = await store.createProject({ title: "A", brief: "B" });
  await store.saveProject({ id: p.id, slides: [{ id: "cover", title: "Capa", body: "", visual: "v" }, { id: "one", title: "Um", body: "", visual: "v" }, { id: "two", title: "Dois", body: "Texto", visual: "v" }] });
  await store.addImage(p.id, "cover", png);
  await store.update(p.id, { textApproved: true });
  let check = () => legible([{ card: 1, legivel: true, problema: "", correcao: "" }, { card: 2, legivel: false, problema: "subtítulo branco sobre o céu claro", correcao: "faixa escura atrás do subtítulo" }]);
  const checks = [];
  const runtime = new Runtime({ store, knowledge, codex: { status: { account: { connected: true } }, run: async (o) => { if (!o.textOnly) return { images: [png] }; checks.push(o); return check(o); } } });
  await runtime.request("generateSlides", { id: p.id });
  await settle(runtime);
  assert.equal(checks.length, 1, "uma conferência para os cards gerados juntos");
  assert.equal(checks[0].references.length, 2);
  assert.ok(checks[0].outputSchema);
  let [, one, two] = store.get(p.id).slides;
  assert.deepEqual(one.legibility, { ok: true, problem: "", fix: "" });
  assert.deepEqual(two.legibility, { ok: false, problem: "subtítulo branco sobre o céu claro", fix: "faixa escura atrás do subtítulo" });
  assert.equal(store.get(p.id).status, "complete");
  // Editar outro campo preserva a marca; a correção pela leitura usa o problema conferido.
  await store.saveProject({ id: p.id, slides: store.get(p.id).slides.map((s) => ({ ...s, prompt: "" })) });
  assert.equal(store.get(p.id).slides[2].legibility.ok, false);
  assert.ok(VISUAL_FIXES.includes("Texto difícil de ler"));
  check = () => { throw new Error("conta sem cota"); };
  await runtime.request("generateSlides", { id: p.id, slideId: "two", fix: { problems: ["Texto difícil de ler"], note: "faixa escura atrás do subtítulo" } });
  await settle(runtime);
  two = store.get(p.id).slides[2];
  assert.equal(two.legibility, undefined, "arte nova sem conferência fica sem marca");
  assert.equal(store.get(p.id).status, "complete");
  assert.equal(store.get(p.id).error, null);
});

test("opções de capa também são conferidas e a capa escolhida leva a marca", async (t) => {
  const store = await fixture(t);
  const p = await store.createProject({ title: "A", brief: "B" });
  await store.saveProject({ id: p.id, slides: [{ id: "one", title: "Capa", body: "", visual: "v" }] });
  await store.update(p.id, { textApproved: true });
  const runtime = new Runtime({ store, knowledge, codex: { status: { account: { connected: true } }, run: async (o) => (o.textOnly ? legible([{ card: 1, legivel: true, problema: "", correcao: "" }, { card: 2, legivel: false, problema: "título sobre a ilustração", correcao: "afaste o título da ilustração" }]) : { images: [png] }) } });
  await runtime.request("generateCovers", { id: p.id, count: 2 });
  await settle(runtime);
  const options = store.get(p.id).coverOptions;
  assert.deepEqual(options.map((o) => o.legibility?.ok), [true, false]);
  const chosen = await store.chooseCover(p.id, options[1].id);
  assert.equal(chosen.slides[0].legibility.problem, "título sobre a ilustração");
});
