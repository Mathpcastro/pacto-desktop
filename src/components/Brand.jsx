import { useEffect, useRef, useState } from "react";
import { Bot, Camera, Check, FileText, GraduationCap, Image as ImageIcon, ImagePlus, Palette as PaletteIcon, Plus, RefreshCw, Scissors, Sparkles, Square, Trash2, UserRound, X } from "lucide-react";
import { palette, slideHtml } from "../../core/templates.mjs";
import { translateUi } from "../../core/i18n.mjs";
import { Grow, Markdown, Spinner, TEMPLATE_FONTS, TemplateFrame } from "../ui.jsx";
import AgentSetup from "./AgentSetup.jsx";
import { InstagramLogo, InstagramSummary } from "./Instagram.jsx";
import { BarChart3 } from "lucide-react";
import Analytics from "./Analytics.jsx";
import Autopilot from "./Autopilot.jsx";
import VisualReferences from "./VisualReferences.jsx";
import UgcPersonas from "./UgcPersonas.jsx";
import BrandCharacters from "./BrandCharacters.jsx";
import { tweetPreviewName } from "./ugc-personas-ui.mjs";

// Marca em seções, como nas configurações dos bons apps: barra lateral à esquerda e uma seção por vez.
const BRAND_TABS = {
  contexto: { group: "Marca", label: "Contexto da marca", icon: FileText },
  design: { group: "Marca", label: "Design Kit", icon: PaletteIcon },
  referencias: { group: "Aparência", label: "Referências visuais", icon: ImagePlus },
  perfil: { group: "Aparência", label: "Perfil", icon: UserRound, title: "Perfil", hint: "Nome, @ e foto que aparecem nos estilos prontos" },
  personagens: { group: "Aparência", label: "Personagens", icon: Sparkles },
  personas: { group: "Aparência", label: "Persona UGC", icon: UserRound },
  fotos: { group: "Aparência", label: "Fotos", icon: Camera, title: "Fotos", hint: "Seu rosto e cenas para as fotos simples" },
  imagens: { group: "Aparência", label: "Imagens da marca", icon: ImageIcon, title: "Imagens da marca", hint: "Logo, produtos e o que pode aparecer nos cards" },
  otimizar: { group: "Ensinar", label: "Otimizar", icon: GraduationCap },
  instagram: { group: "Conexões", label: "Instagram", icon: null },
  analytics: { group: "Conexões", label: "Analytics", icon: BarChart3 },
  piloto: { group: "Conexões", label: "Piloto automático", icon: Bot },
  agentes: { group: "Conexões", label: "Agentes", icon: Bot },
};
const TAB_KEY = "carrossell-brand-tab";
function BrandNav({ tab, onTab, meta }) {
  let group = "";
  return (
    <nav className="brand-nav" aria-label="Seções da marca">
      {Object.entries(BRAND_TABS).map(([id, t]) => {
        const head = t.group !== group ? (group = t.group) : null;
        const Icon = t.icon;
        return (
          <div key={id} style={{ display: "contents" }}>
            {head && <span className="brand-nav-group">{head}</span>}
            <button aria-current={tab === id ? "page" : undefined} onClick={() => onTab(id)}>
              {Icon ? <Icon size={16} /> : <InstagramLogo size={16} />}
              <span className="label">{t.label}</span>
              {meta[id] ? <small>{meta[id]}</small> : null}
            </button>
          </div>
        );
      })}
    </nav>
  );
}

function DocSection({ title, value, onSave, hint, extra }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value || "");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(value || "");
  }, [value, editing]);
  return (
    <section className="card-box" aria-label={title}>
      <div className="section-head">
        <h2>{title}</h2>
        <span className="spacer" />
        {editing ? (
          <>
            <button className="ghost-btn" onClick={() => setEditing(false)}>
              Cancelar
            </button>
            <button
              className="btn small primary"
              onClick={async () => {
                if (await onSave(draft)) setEditing(false);
              }}
            >
              Salvar
            </button>
          </>
        ) : (
          <button className="btn small" onClick={() => setEditing(true)}>
            Editar
          </button>
        )}
      </div>
      {extra}
      {editing ? (
        <label className="fld">
          <span>
            Documento usado pela IA <small>{hint}</small>
          </span>
          <Grow value={draft} onChange={(e) => setDraft(e.target.value)} />
        </label>
      ) : value ? (
        <>
          <Markdown text={value} clamp={!open} />
          {value.length > 900 && (
            <button className="link-btn" onClick={() => setOpen(!open)}>
              {open ? "Mostrar menos" : "Ler tudo"}
            </button>
          )}
        </>
      ) : (
        <p className="hint">Ainda não preenchido. Use “Refazer entrevista” para montar com o Carrossell.</p>
      )}
    </section>
  );
}

// Perfis antigos têm um Contexto que descreve o produto. Este bloco pede uma versão com
// estratégia de venda (público, territórios, mistura de posts e CTA) e só salva se a pessoa escolher.
// Arte com IA: estilo das ilustrações e tipografia. "Automático" segue o negócio descrito no Contexto.
function ArtDirection({ state, request, onNotice }) {
  const direction = state.artDirection;
  const styles = state.artStyles;
  const [saving, setSaving] = useState(false);
  if (!direction || !styles) return null;
  const saved = state.settings?.artDirection || {};
  const label = (list, id) => list.find((item) => item.id === id)?.label || "";
  const save = async (key, value) => {
    setSaving(true);
    try {
      await request("saveSettings", { artDirection: { ...saved, [key]: value } });
      onNotice?.("Direção de arte salva. Vale para as próximas artes.");
    } catch {} finally { setSaving(false); }
  };
  const field = (key, title, list) => (
    <label className="fld art-direction-field">
      <span>{title}</span>
      <select value={saved[key] || ""} disabled={saving} onChange={(event) => save(key, event.target.value)}>
        <option value="">Automático · {label(list, direction.auto[key])}</option>
        {list.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
  );
  return (
    <section className="card-box art-direction" aria-labelledby="art-direction-title">
      <div className="section-head"><h2 id="art-direction-title">Direção de arte</h2></div>
      <p className="hint">Usada no estilo Arte com IA. No automático, o Carrossell escolhe pelo seu negócio; troque se quiser outro visual.</p>
      <div className="art-direction-grid">
        {field("illustration", "Estilo das ilustrações", styles.illustration)}
        {field("type", "Tipografia", styles.type)}
      </div>
    </section>
  );
}

function StrategyImprover({ value, request, connected, working, onSave }) {
  const [proposal, setProposal] = useState(null);
  const [failed, setFailed] = useState("");
  const running = working === "strategy";
  if (!value?.trim()) return null;
  const run = async () => {
    setFailed("");
    try {
      const result = await request("improveBrandStrategy");
      if (result?.proposal?.document) setProposal(result.proposal);
    } catch (error) {
      setFailed(String(error?.message || "").replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, "") || "Não foi possível melhorar agora. Tente de novo.");
    }
  };
  return (
    <section className="card-box strategy-box" aria-label="Estratégia de venda do Contexto">
      {proposal ? <>
        <div className="section-head"><h2>Nova versão com estratégia de venda</h2></div>
        {proposal.reply && <p className="hint">{proposal.reply}</p>}
        <Markdown text={proposal.document} />
        <div className="row">
          <button className="btn small primary" onClick={async () => { if (await onSave(proposal.document)) setProposal(null); }}>Usar esta versão</button>
          <button className="ghost-btn" onClick={() => setProposal(null)}>Manter a atual</button>
        </div>
        <p className="hint">A versão atual só é trocada se você escolher "Usar esta versão". Depois dá para editar normalmente.</p>
      </> : <>
        <div className="section-head"><h2>Melhorar a estratégia de venda</h2></div>
        <p className="hint">O Carrossell reescreve o seu Contexto como um plano de venda: para quem falar, quais assuntos atraem o cliente antes de ele conhecer o produto, quanto de cada tipo de post e onde o produto entra. Os fatos do seu negócio continuam os mesmos, e você revisa antes de trocar.</p>
        <div className="row">
          <button className="btn small" disabled={!connected || Boolean(working)} onClick={run}>{running ? <><Spinner /> Melhorando…</> : "Melhorar estratégia"}</button>
          {running && <button className="ghost-btn" onClick={() => request("cancelWork").catch(() => {})}>Parar</button>}
          {!connected && <span className="hint">Conecte sua conta ChatGPT para usar.</span>}
        </div>
        {failed && <p className="hint" role="alert" style={{ color: "var(--danger)" }}>{failed}</p>}
      </>}
    </section>
  );
}

export default function Brand({ state, request, isPending, onRedo, onManual, onNotice, onInstagram, onAgents, target }) {
  const profile = state.profile || {};
  const media = state.media || { faces: [], scenes: [], verified: true };
  const avatars = (state.personas || []).filter((persona) => persona.anchor);
  const assets = media.assets || [];
  const brand = state.brandInfo || {};
  const colors = palette(profile.designKit || "");
  const connected = Boolean(state.account?.connected);
  const working = state.working;
  const [name, setName] = useState(media.displayName || "");
  const [handle, setHandle] = useState(media.handle || "");
  const [newScene, setNewScene] = useState("");
  const [tip, setTip] = useState("");
  const [area, setArea] = useState("texto");
  const feedback = state.feedback || [];
  const AREA_LABEL = { texto: "Texto", visual: "Visual", geral: "Tudo" };
  useEffect(() => {
    setName(media.displayName || "");
    setHandle(media.handle || "");
  }, [media.displayName, media.handle]);
  const saveMedia = (patch) => request("saveMedia", patch).then(() => true).catch(() => false);
  const saveDoc = (key) => (value) => request("saveProfile", { profile: { ...profile, [key]: value } }).then(() => (onNotice("Marca atualizada. Vale para os próximos projetos."), true)).catch(() => false);
  const pickImage = async () => {
    try {
      const ref = await request("importReference");
      return ref?.dataUrl ? ref : null;
    } catch {
      return null;
    }
  };
  const approved = media.scenes.filter((s) => s.status === "approved").length;
  const pendingScenes = media.scenes.filter((s) => s.status === "pending").length;
  const tweet = slideHtml({
    style: "tweet",
    slide: { title: translateUi(state.settings?.language, "Assim o seu perfil aparece no estilo Tweet.") },
    brand: { ...brand, name: tweetPreviewName(name, state), handle: handle || brand.handle, avatar: media.avatar ?? brand.avatar, verified: media.verified !== false },
    fonts: TEMPLATE_FONTS,
    locale: state.settings?.language === "es" ? "es" : "pt-BR",
  });
  const busyMedia = ["scenes", "scene", "cutout"].includes(working);
  // Cenas aprovadas esperam a vez: uma foto é gerada por vez, e antes a segunda aprovação falhava calada
  // enquanto a primeira estava sendo gerada.
  const sceneQueue = useRef([]);
  const [queuedScenes, setQueuedScenes] = useState([]);
  useEffect(() => {
    if (working || !connected) return;
    const waiting = (state.media?.scenes || []).filter((s) => s.status === "approved" && !s.image);
    sceneQueue.current = sceneQueue.current.filter((id) => waiting.some((s) => s.id === id));
    setQueuedScenes(sceneQueue.current);
    const next = sceneQueue.current.shift();
    if (next) request("sceneImage", { id: next }).catch(() => {}).finally(() => setQueuedScenes([...sceneQueue.current]));
  }, [working, connected, state.media?.scenes, request]);
  const approveScene = async (scene) => {
    if (!(await saveMedia({ scene: { id: scene.id, status: "approved" } }))) return;
    if (!scene.image && !sceneQueue.current.includes(scene.id)) { sceneQueue.current.push(scene.id); setQueuedScenes([...sceneQueue.current]); }
  };
  const [tab, setTabState] = useState(() => {
    try {
      const saved = localStorage.getItem(TAB_KEY);
      return BRAND_TABS[saved] ? saved : "contexto";
    } catch {
      return "contexto";
    }
  });
  const setTab = (id) => {
    setTabState(id);
    try {
      localStorage.setItem(TAB_KEY, id);
    } catch {}
  };
  useEffect(() => {
    if (target?.tab && BRAND_TABS[target.tab]) setTab(target.tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.n]);
  const igAccounts = (state.composio?.accounts || []).filter((a) => a.status === "ACTIVE");
  const meta = {
    referencias: profile.references?.length ? String(profile.references.length) : "",
    contexto: profile.brandContext?.trim() ? "" : "vazio",
    design: profile.designKit?.trim() ? "" : "vazio",
    perfil: media.handle ? `@${media.handle}` : "",
    fotos: media.faces.length || approved ? String(media.faces.length + approved) : "",
    imagens: assets.length ? String(assets.length) : "",
    personagens: state.characters?.length ? String(state.characters.length) : "",
    otimizar: feedback.length ? String(feedback.length) : "",
    instagram: igAccounts.length ? String(igAccounts.length) : "",
  };
  return (
    <main className="page brand-page">
      <div className="section-head" style={{ alignItems: "flex-end" }}>
        <div style={{ display: "grid", gap: 6 }}>
          <h1 className="page-title">{brand.name || "Sua marca"}</h1>
          <p className="page-sub">Tudo o que a IA usa em cada geração: o Contexto Oficial da Marca, o Design Kit e as suas fotos.</p>
        </div>
        <span className="spacer" />
        <button className="ghost-btn" onClick={onManual}>
          Preencher em formulário
        </button>
        <button className="btn" onClick={onRedo}>
          <RefreshCw size={15} /> Refazer pelo link ou entrevista
        </button>
      </div>
      <div className="brand-layout">
        <BrandNav tab={tab} onTab={setTab} meta={meta} />
        <div className="brand-pane">
      {tab === "personagens" && <BrandCharacters key={state.profileId} state={state} request={request} connected={connected} onNotice={onNotice} onTab={setTab} />}
      {tab === "personas" && <UgcPersonas key={state.profileId} state={state} request={request} isPending={isPending} connected={connected} onNotice={onNotice} />}
      {tab === "otimizar" && (
      <section className="card-box optimize" aria-label="Otimizar o Carrossell">
        <div className="section-head">
          <h2>Otimizar o Carrossell</h2>
          <span className="hint">O que você ensinar aqui vale para todos os próximos carrosséis.</span>
        </div>
        <form
          className="feedback-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (tip.trim().length < 3) return;
            try {
              await request("addFeedback", { text: tip.trim(), area });
              setTip("");
              onNotice("Anotado. Os próximos carrosséis seguem isso.");
            } catch {}
          }}
        >
          <Grow aria-label="Feedback para o Carrossell" value={tip} maxLength={600} placeholder="Ex.: textos mais curtos e diretos; nunca use emoji; capas com fundo escuro; sempre cite o teste grátis de 14 dias" onChange={(e) => setTip(e.target.value)} />
          <div className="row">
            <div className="seg" role="radiogroup" aria-label="Vale para" style={{ margin: 0 }}>
              {Object.entries(AREA_LABEL).map(([k, l]) => (
                <button type="button" key={k} role="radio" aria-checked={area === k} aria-pressed={area === k} onClick={() => setArea(k)}>
                  {l}
                </button>
              ))}
            </div>
            <span className="spacer" />
            <button className="btn small primary" disabled={tip.trim().length < 3}>
              Ensinar
            </button>
          </div>
        </form>
        {feedback.length > 0 && (
          <ul className="feedback-list" aria-label="O que o Carrossell já aprendeu">
            {feedback.map((f) => (
              <li key={f.id}>
                <span className="chip">{AREA_LABEL[f.area] || f.area}</span>
                <span>{f.text}</span>
                <button type="button" className="icon-only" aria-label={`Remover: ${f.text}`} onClick={() => request("removeFeedback", { id: f.id }).catch(() => {})}>
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="row">
          <span className="hint" style={{ flex: 1 }}>Quer copy ainda mais certeira? Responda a entrevista completa ou atualize pelo link do produto.</span>
          <button className="btn small" onClick={onRedo}>
            Melhorar Contexto e Design Kit
          </button>
        </div>
      </section>
      )}
      {busyMedia && (tab === "fotos" || tab === "perfil") && (
        <div className="work-strip" role="status">
          <Spinner />
          <span>{working === "scenes" ? "Sugerindo cenas para as suas fotos…" : working === "cutout" ? "Recortando a sua foto…" : "Gerando a foto da cena…"}</span>
          <button className="ghost-btn" onClick={() => request("cancelWork").catch(() => {})}>
            <Square size={12} /> Parar
          </button>
        </div>
      )}
        {tab === "referencias" && <VisualReferences key={state.profileId} profile={profile} request={request} onNotice={onNotice} />}
        {tab === "contexto" && <StrategyImprover value={profile.brandContext} request={request} connected={connected} working={working} onSave={saveDoc("brandContext")} />}
        {tab === "contexto" && <DocSection title="Contexto da marca" value={profile.brandContext} hint="Aula 02" onSave={saveDoc("brandContext")} />}
        {tab === "design" && <ArtDirection state={state} request={request} onNotice={onNotice} />}
        {tab === "design" && (
        <DocSection
          title="Design Kit"
          value={profile.designKit}
          hint="Aula 05"
          onSave={saveDoc("designKit")}
          extra={
            <div className="swatches" aria-label="Paleta usada nos modelos">
              {[
                ["Destaque", colors.accent],
                ["Texto", colors.ink],
                ["Fundo", colors.paper],
                ["Apoio", colors.soft],
              ].map(([label, hex]) => (
                <div className="swatch" key={label}>
                  <i style={{ background: hex }} />
                  <b>{label}</b>
                  <code>{hex}</code>
                </div>
              ))}
            </div>
          }
        />
        )}
        {["perfil", "fotos", "imagens"].includes(tab) && (
        <section className="card-box full" aria-label={BRAND_TABS[tab].title}>
          <div className="section-head">
            <h2>{BRAND_TABS[tab].title}</h2>
            <span className="hint">{BRAND_TABS[tab].hint}</span>
          </div>
          {tab === "perfil" && (
          <div className="sub">
            <div className="sub-head">
              <b>Foto de perfil</b>
              <span className="hint">Aparece no app e nos estilos Tweet e Capa com sua foto</span>
            </div>
            <div className="profile-row">
              {media.avatar ? <img className="big-avatar" src={media.avatar} alt="Foto de perfil" /> : <span className="big-avatar">{(brand.name || "?").charAt(0)}</span>}
              <div style={{ display: "grid", gap: 10, minWidth: 220 }}>
                <div className="row">
                  <button
                    className="btn small"
                    onClick={async () => {
                      const ref = await pickImage();
                      if (ref && (await saveMedia({ avatar: ref.dataUrl }))) onNotice("Foto de perfil atualizada.");
                    }}
                  >
                    <ImagePlus size={15} /> {media.avatar ? "Trocar foto" : "Enviar foto"}
                  </button>
                  {media.avatar && (
                    <button className="ghost-btn" onClick={() => saveMedia({ avatar: "" })}>
                      Remover
                    </button>
                  )}
                </div>
                {avatars.length > 0 && (
                  <label className="fld">
                    <span>Avatar salvo como foto de perfil</span>
                    <select value={media.avatarPersonaId || ""} disabled={isPending("setProfileAvatar") || isPending("saveMedia")}
                      onChange={(event) => request("setProfileAvatar", { id: event.target.value })
                        .then(() => onNotice("Foto de perfil atualizada.")).catch(() => {})}>
                      <option value="" disabled>Escolher da biblioteca de avatares</option>
                      {avatars.map((avatar) => <option key={avatar.id} value={avatar.id} data-user-text>{avatar.nome}</option>)}
                    </select>
                  </label>
                )}
                <div className="row">
                  <label className="fld" style={{ width: 150 }}>
                    <span>Nome</span>
                    <input value={name} maxLength={80} placeholder={profile.brand || "Sua marca"} onChange={(e) => setName(e.target.value)} onBlur={() => name !== (media.displayName || "") && saveMedia({ displayName: name.trim() })} />
                  </label>
                  <label className="fld" style={{ width: 150 }}>
                    <span>@ do Instagram</span>
                    <input value={handle} maxLength={60} placeholder="seuperfil" onChange={(e) => setHandle(e.target.value)} onBlur={() => handle !== (media.handle || "") && saveMedia({ handle })} />
                  </label>
                </div>
                <label className="toggle">
                  <input type="checkbox" checked={media.verified !== false} onChange={(e) => saveMedia({ verified: e.target.checked })} />
                  Mostrar selo de verificado
                </label>
              </div>
              <div className="tweet-preview">
                <TemplateFrame html={tweet} width={1080} height={1350} title="Prévia do perfil no estilo Tweet" />
              </div>
            </div>
          </div>
          )}
          {tab === "fotos" && (
          <div className="sub">
            <div className="sub-head">
              <b>Fotos com o seu rosto</b>
              <span className="hint">{media.faces.length} de 10 · usadas em Foto de fundo e Capa com sua foto</span>
            </div>
            <div className="photo-grid">
              {media.faces.map((f) => {
                const cut = f.onColor?.[colors.accent];
                return (
                  <div className="tile" key={f.id}>
                    <div className="pic">
                      <img src={cut || f.dataUrl} alt={f.name} />
                      <button className="icon-only" aria-label={`Remover ${f.name}`} onClick={() => saveMedia({ removeFace: f.id })}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                    {cut ? (
                      <span className="chip good">
                        <Check size={12} /> Recorte pronto
                      </span>
                    ) : (
                      <button className="link-btn" disabled={!connected || Boolean(working)} onClick={() => request("faceOnColor", { id: f.id, color: colors.accent }).catch(() => {})}>
                        <Scissors size={13} /> Recortar na cor da marca
                      </button>
                    )}
                  </div>
                );
              })}
              {media.faces.length < 10 && (
                <button
                  className="add-tile"
                  onClick={async () => {
                    const ref = await pickImage();
                    if (ref && (await saveMedia({ addFaces: [ref] }))) onNotice("Foto adicionada.");
                  }}
                >
                  <Plus size={20} />
                  Adicionar foto
                </button>
              )}
            </div>
            <p className="hint">Envie fotos suas: de frente, trabalhando, sorrindo, em pé. Fotos de outras pessoas só com autorização delas. O Carrossell não gera rostos de pessoas reais nem famosas.</p>
          </div>
          )}
          {tab === "imagens" && (
          <div className="sub">
            <div className="sub-head">
              <b>Imagens da marca</b>
              <span className="hint">{assets.length} de 12 · logo, produtos e o que pode aparecer nos cards</span>
            </div>
            <div className="photo-grid">
              {assets.map((a) => (
                <div className="tile" key={a.id}>
                  <div className="pic asset">
                    <img src={a.dataUrl} alt={a.name} />
                    <button className="icon-only" aria-label={`Remover ${a.name}`} onClick={() => saveMedia({ removeAsset: a.id })}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <span className="tile-name" title={a.name}>{a.name}</span>
                  <select aria-label={`Tipo de ${a.name}`} value={a.kind} onChange={(e) => saveMedia({ asset: { id: a.id, kind: e.target.value } })}>
                    <option value="logo">Logo</option>
                    <option value="produto">Produto</option>
                    <option value="outro">Outra imagem</option>
                  </select>
                </div>
              ))}
              {assets.length < 12 && (
                <button
                  className="add-tile"
                  onClick={async () => {
                    const ref = await pickImage();
                    if (ref && (await saveMedia({ addAssets: [{ name: ref.name.replace(/\.[a-z]+$/i, ""), dataUrl: ref.dataUrl, kind: assets.some((x) => x.kind === "logo") ? "produto" : "logo" }] }))) onNotice("Imagem adicionada à marca.");
                  }}
                >
                  <Plus size={20} />
                  Adicionar imagem
                </button>
              )}
            </div>
            {assets.some((a) => a.kind === "logo") && (
              <label className="toggle">
                <input type="checkbox" checked={media.logoOnCards !== false} onChange={(e) => saveMedia({ logoOnCards: e.target.checked })} />
                Colocar o logo no canto de todos os cards da Arte com IA
              </label>
            )}
            <p className="hint">Com a opção ligada, o Carrossell cola o seu logo, igual ao arquivo enviado, no canto de cada card feito com IA. Desligada, o logo só aparece quando a IA escolher. Produtos e outras imagens aparecem no card que você escolher, ou o Carrossell escolhe ao escrever o texto. Nos estilos prontos, a imagem entra no próprio card.</p>
          </div>
          )}
          {tab === "fotos" && (
          <div className="sub">
            <div className="sub-head">
              <b>Cenas para fotos simples</b>
              <span className="hint">
                {approved} aprovadas{pendingScenes ? ` · ${pendingScenes} para revisar` : ""} · usadas no estilo Texto + foto
              </span>
              <span className="spacer" />
              <button className="btn small" disabled={!connected || Boolean(working)} onClick={() => request("suggestScenes").catch(() => {})}>
                <Sparkles size={15} /> Sugerir cenas
              </button>
            </div>
            <p className="hint">As cenas chegam como ideia em texto, a partir do seu Contexto da Marca. Aprove as que combinam: o Carrossell gera a foto de cada uma, uma por vez. Cada cena vira uma série de fotos do mesmo ambiente, e cada card usa uma foto da série.</p>
            <div className="scene-grid">
              {media.scenes.map((s) => (
                <div className={`scene ${s.status}`} key={s.id}>
                  <div className="pic">{s.image ? <img src={s.image} alt={s.label} /> : s.status === "approved" ? <span>{queuedScenes.includes(s.id) ? "Na fila para gerar a foto" : working === "scene" ? "Gerando fotos…" : "Foto ainda não gerada"}</span> : <span className="scene-idea"><small>Ideia da cena</small>{s.prompt || s.label}<b>Aprove para gerar a foto</b></span>}</div>
                  {s.images?.length > 1 && (
                    <div className="series" aria-label={`${s.images.length} fotos do mesmo ambiente`}>
                      {s.images.map((img, i) => (
                        <img key={i} src={img} alt={`${s.label}, foto ${i + 1}`} />
                      ))}
                    </div>
                  )}
                  <div className="body">
                    <b>{s.label}</b>
                    <div className="row">
                      {s.status === "approved" ? (
                        <>
                          <span className="chip good">
                            <Check size={12} /> Aprovada
                          </span>
                          <span className="spacer" />
                          <button className="ghost-btn" disabled={!connected || Boolean(working)} onClick={() => request("sceneImage", { id: s.id, count: s.image ? 3 : 1 }).catch(() => {})}>
                            {s.image ? "+3 fotos do ambiente" : "Gerar foto"}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            className="btn small primary"
                            onClick={() => approveScene(s)}
                          >
                            Aprovar
                          </button>
                          {s.status !== "rejected" && (
                            <button className="btn small" onClick={() => saveMedia({ scene: { id: s.id, status: "rejected" } })}>
                              Recusar
                            </button>
                          )}
                        </>
                      )}
                      <button className="icon-only" aria-label={`Remover cena ${s.label}`} onClick={() => saveMedia({ removeScene: s.id })}>
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <form
              className="row"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newScene.trim()) return;
                if (await saveMedia({ addScenes: [{ label: newScene.trim(), prompt: newScene.trim() }] })) setNewScene("");
              }}
            >
              <label className="fld" style={{ flex: 1, minWidth: 220 }}>
                <span>Sugerir uma cena sua</span>
                <input value={newScene} maxLength={160} placeholder="Ex.: xícara de café ao lado da agenda de papel" onChange={(e) => setNewScene(e.target.value)} />
              </label>
              <button className="btn small" style={{ alignSelf: "flex-end" }} disabled={!newScene.trim() || isPending("saveMedia")}>
                <Plus size={15} /> Adicionar
              </button>
            </form>
          </div>
          )}
        </section>
        )}
      {tab === "instagram" && <InstagramSummary state={state} request={request} onNotice={onNotice} onOpen={onInstagram} />}
      {tab === "analytics" && <Analytics key={state.profileId} state={state} request={request} onNotice={onNotice} onInstagram={onInstagram} />}
      {tab === "piloto" && <Autopilot key={state.profileId} state={state} request={request} onNotice={onNotice} />}
      {tab === "agentes" && <AgentSetup request={request} isPending={isPending} onNotice={onNotice} onOpen={onAgents} />}
        </div>
      </div>
    </main>
  );
}
