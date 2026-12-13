import { useState } from "react";
import { ImagePlus, Plus, Sparkles, Trash2, UserRound } from "lucide-react";
import { Grow, Spinner } from "../ui.jsx";

const LIMIT = 4;
const empty = { nome: "", descricao: "", image: "" };

// Personagens fixos da marca: aparecem de novo nos carrosséis com arte por IA, sempre com o mesmo jeito.
// Podem ser um mascote ou desenho (imagem enviada ou desenhada pela IA) ou um avatar UGC já criado.
export default function BrandCharacters({ state, request, connected, onNotice, onTab }) {
  const characters = state.characters || [];
  const personas = state.personas || [];
  const avatars = personas.filter((p) => p.anchor && !characters.some((c) => c.personaId === p.id));
  const [draft, setDraft] = useState(null);
  const [drawing, setDrawing] = useState("");
  const busy = Boolean(state.working) || Boolean(drawing);
  const full = characters.length >= LIMIT;
  const imageOf = (c) => (c.personaId ? personas.find((p) => p.id === c.personaId)?.anchor : c.image) || "";
  const save = (character) => request("saveCharacter", { character }).then(() => true).catch(() => false);

  const draw = async (target) => {
    setDrawing(target.id || "draft");
    try {
      const result = await request("generateCharacterImage", target.id ? { id: target.id } : { character: { nome: target.nome, descricao: target.descricao } });
      if (!target.id && result?.image) setDraft((d) => d && { ...d, image: result.image });
    } catch {
    } finally {
      setDrawing("");
    }
  };
  const upload = async () => {
    try {
      const ref = await request("importReference");
      if (ref?.dataUrl) setDraft((d) => d && { ...d, image: ref.dataUrl });
    } catch {}
  };

  return (
    <section className="card-box full characters" aria-label="Personagens da marca">
      <div className="section-head">
        <h2>Personagens da marca</h2>
        <span className="hint">Voltam em todo carrossel com arte por IA, sempre com o mesmo jeito. Até 4.</span>
      </div>
      <p className="hint">
        Um elenco fixo faz o seu perfil ser reconhecido no feed. A IA coloca o personagem nos cards em que ele combina com o assunto e manda a imagem dele junto, para não mudar de cara.
      </p>

      <div className="photo-grid">
        {characters.map((c) => {
          const image = imageOf(c);
          return (
            <div className="tile character" key={c.id}>
              <div className="pic">
                {image ? <img src={image} alt={c.nome} /> : drawing === c.id ? <Spinner /> : <UserRound size={28} aria-hidden="true" />}
                <button className="icon-only" aria-label={`Remover ${c.nome}`} disabled={busy} onClick={() => request("deleteCharacter", { id: c.id }).catch(() => {})}>
                  <Trash2 size={14} />
                </button>
              </div>
              <span className="tile-name" title={c.nome} data-user-text>{c.nome}</span>
              <small className="hint">{c.personaId ? "Avatar UGC" : c.descricao || "Mascote"}</small>
              {!c.personaId && !c.image && (
                <button className="link-btn" disabled={busy || !connected || !c.descricao} onClick={() => draw(c)}>
                  <Sparkles size={13} /> Desenhar com IA
                </button>
              )}
              <label className="toggle">
                <input type="checkbox" checked={c.ativo !== false} disabled={busy} onChange={(e) => save({ id: c.id, ativo: e.target.checked })} />
                Usar nos carrosséis
              </label>
            </div>
          );
        })}
        {!full && !draft && (
          <button className="add-tile" disabled={busy} onClick={() => setDraft({ ...empty })}>
            <Plus size={20} />
            Criar mascote ou desenho
          </button>
        )}
      </div>

      {draft && (
        <form
          className="sub character-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save({ nome: draft.nome.trim(), descricao: draft.descricao.trim(), image: draft.image })) {
              setDraft(null);
              onNotice("Personagem salvo. Entra nos próximos carrosséis com arte por IA.");
            }
          }}
        >
          <div className="sub-head">
            <b>Novo personagem</b>
          </div>
          <div className="character-edit">
            <div className="pic">{draft.image ? <img src={draft.image} alt="Imagem do personagem" /> : drawing === "draft" ? <Spinner /> : <UserRound size={28} aria-hidden="true" />}</div>
            <div className="character-fields">
              <label className="fld">
                <span>Nome</span>
                <input aria-label="Nome do personagem" placeholder="Nome (ex.: Dona Fermento)" maxLength={60} value={draft.nome} onChange={(e) => setDraft({ ...draft, nome: e.target.value })} />
              </label>
              <label className="fld">
                <span>Como ele é</span>
                <Grow aria-label="Como ele é" placeholder="Como ele é: aparência, roupa, cores e jeito (ex.: um pão de fermentação natural com lenço vermelho, calmo e sem pressa)" maxLength={600} value={draft.descricao} onChange={(e) => setDraft({ ...draft, descricao: e.target.value })} />
              </label>
              <div className="row">
                <button type="button" className="ghost-btn small" disabled={busy || !connected || !draft.nome.trim() || !draft.descricao.trim()} onClick={() => draw(draft)}>
                  <Sparkles size={14} /> {draft.image ? "Desenhar de novo" : "Desenhar com IA"}
                </button>
                <button type="button" className="ghost-btn small" disabled={busy} onClick={upload}>
                  <ImagePlus size={14} /> Enviar imagem
                </button>
              </div>
            </div>
          </div>
          <div className="row">
            <span className="spacer" />
            <button type="button" className="ghost-btn small" onClick={() => setDraft(null)}>
              Cancelar
            </button>
            <button className="btn small primary" disabled={busy || !draft.nome.trim() || (!draft.descricao.trim() && !draft.image)}>
              Salvar personagem
            </button>
          </div>
        </form>
      )}

      <div className="sub">
        <div className="sub-head">
          <b>Usar um avatar de IA UGC</b>
          <span className="hint">A pessoa criada em Persona UGC vira personagem, com a mesma foto-âncora</span>
        </div>
        {avatars.length > 0 ? (
          <div className="sugg">
            {avatars.map((p) => (
              <button
                key={p.id}
                disabled={busy || full}
                onClick={async () => {
                  if (await save({ personaId: p.id })) onNotice("Avatar adicionado aos personagens da marca.");
                }}
              >
                <UserRound size={13} /> <span data-user-text>{p.nome}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="hint">{personas.some((p) => p.anchor) ? "Todos os seus avatares já são personagens." : "Você ainda não tem avatar com foto-âncora."}</p>
        )}
        <button className="link-btn" onClick={() => onTab("personas")}>
          Criar um avatar de IA UGC
        </button>
      </div>
    </section>
  );
}
