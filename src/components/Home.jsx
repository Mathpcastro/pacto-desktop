import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  Copy,
  ImagePlus,
  Minus,
  MoreHorizontal,
  Plus,
  Radar,
  ScanSearch,
  Search,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  X,
  ArrowRight,
  CheckSquare,
  Compass,
  SlidersHorizontal,
} from "lucide-react";
import { rhythm } from "../../core/rhythm.mjs";
import Dialog from "./Dialog.jsx";
import { FORMAT_LABEL, Grow, STYLE_LIST, Spinner, firstLine, statusLabels, usePopover } from "../ui.jsx";
import { formatLocale } from "../i18n.js";
import { InstagramSummary } from "./Instagram.jsx";
import { replaceReferenceAttachment } from "../referenceLibrary.js";

const References = lazy(() => import("./References.jsx"));

// Carrosséis criados por um agente pela CLI ("carrossell criar --agente claude").
const AGENT_NAMES = { claude: "Claude", gemini: "Gemini", codex: "Codex" };
const FORMATS = [
  ["carrossel", "Carrossel", "Instagram · 4:5"],
  ["material", "Material gratuito", "PDF A4 para entregar na DM"],
  ["apresentacao", "Apresentação", "PDF 16:9 · proposta, pitch, empresa"],
];
const SIZES = [
  [0, "Automático", "O Carrossell decide"],
  ...Array.from({ length: 10 }, (_, index) => {
    const value = index + 1;
    return [value, String(value), ""];
  }),
];
const PLACEHOLDER = {
  carrossel: "Escreva o tema, cole uma ideia ou descreva uma referência…",
  material: "Que material a pessoa recebe? Ex.: checklist da confirmação para quem comentar CHECKLIST",
  apresentacao: "Para quem é a apresentação e o que ela precisa mostrar?",
};
const SOURCES = [
  ["radar", "Radar"],
  ["modelador", "Referências"],
  ["replicador", "Vencedores"],
];
// "Hoje", "Ontem" ou a data por extenso (com o ano só quando não é o ano atual).
function createdDay(iso, now = new Date()) {
  const d = new Date(iso || 0);
  if (Number.isNaN(d.getTime()) || !iso) return "Sem data";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Hoje";
  if (d.toDateString() === yesterday.toDateString()) return "Ontem";
  return d.toLocaleDateString(formatLocale(), { day: "numeric", month: "long", ...(d.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
}
const unit = (format, n) => `${n} ${format === "carrossel" ? `card${n === 1 ? "" : "s"}` : format === "material" ? `página${n === 1 ? "" : "s"}` : `slide${n === 1 ? "" : "s"}`}`;

function Ring({ value, goal }) {
  const c = 2 * Math.PI * 26;
  const pct = Math.min(1, value / Math.max(1, goal));
  return (
    <svg className="ring" viewBox="0 0 64 64" aria-hidden="true">
      <circle className="track" cx="32" cy="32" r="26" />
      <circle className="fill" cx="32" cy="32" r="26" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} transform="rotate(-90 32 32)" />
      <text x="32" y="37" textAnchor="middle">{`${value}/${goal}`}</text>
    </svg>
  );
}

function Measure({ project, request, onDone }) {
  const [m, setM] = useState({ comments: "", saves: "", sales: "" });
  const [busy, setBusy] = useState("");
  const values = { id: project.id, comments: Number(m.comments) || 0, saves: Number(m.saves) || 0, sales: Number(m.sales) || 0 };
  return (
    <form
      className="pending-item"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy("save");
        try {
          await request("recordResults", values);
          onDone("Resultado salvo.");
        } catch {
        } finally {
          setBusy("");
        }
      }}
    >
      <div className="metrics">
        {[
          ["comments", "Comentários"],
          ["saves", "Salvamentos"],
          ["sales", "Vendas"],
        ].map(([k, l]) => (
          <label className="fld" key={k}>
            <span>{l}</span>
            <input type="number" min="0" inputMode="numeric" value={m[k]} onChange={(e) => setM({ ...m, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <div className="row">
        <span className="spacer" />
        <button type="button" className="ghost-btn" onClick={() => onDone("")}>
          Cancelar
        </button>
        <button className="btn small primary" disabled={Boolean(busy)}>
          {busy === "save" ? "Salvando…" : "Salvar resultado"}
        </button>
      </div>
    </form>
  );
}

import { CONTENT_LANGUAGE_OPTIONS, contentLanguageLabel, defaultContentLanguage } from "../contentLanguages.js";

export default function Home({ view, state, request, isPending, onOpen, onNotice, onShowHome, composerRef, connected, onAgents, onDiscover, onView, pendingReviews, onStories, onInstagram, target, onImportReferences, referenceImporting, referenceRevision, onBrand }) {
  const pop = usePopover();
  const [text, setText] = useState("");
  const [format, setFormat] = useState("carrossel");
  const [style, setStyle] = useState("ia");
  const [pickedPersona, setPickedPersona] = useState("");
  const [productLink, setProductLink] = useState("");
  const [productImage, setProductImage] = useState(null);
  const [importingProduct, setImportingProduct] = useState(false);
  const ugc = format === "carrossel" && style === "ugc";
  const personas = (state.personas || []).filter((p) => p.anchor);
  const selectedAvatar = personas.find((p) => p.id === pickedPersona);
  const defaultAvatar = personas.find((p) => p.id === state.activePersonaId);
  const persona = selectedAvatar || defaultAvatar;
  const [goal, setGoal] = useState("");
  const [size, setSize] = useState(0);
  const [architectureId, setArchitectureId] = useState("");
  const [more, setMore] = useState(false);
  const [adjustments, setAdjustments] = useState(false);
  const [editorialLine, setEditorialLine] = useState("");
  const [visualConcept, setVisualConcept] = useState("");
  const [creating, setCreating] = useState(false);
  // Idioma do carrossel: começa no padrão do perfil e a última escolha vira o novo padrão.
  const [pickedLanguage, setPickedLanguage] = useState(null);
  const language = pickedLanguage || defaultContentLanguage(state);
  const [source, setSource] = useState("radar");
  const [allIdeas, setAllIdeas] = useState(false);
  const [openIdea, setOpenIdea] = useState(null);
  const [tool, setTool] = useState(null);
  const [focus, setFocus] = useState("");
  const [reference, setReference] = useState("");
  const [images, setImages] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [measuring, setMeasuring] = useState(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [showAll, setShowAll] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const architectures = state.architectures || [];
  const goals = state.goals || [];
  const data = rhythm(state.projects, state.settings);
  const working = state.working;
  const ideaBusy = ["radar", "modelador", "replicador"].includes(working) || isPending("radar") || isPending("modelReference") || isPending("replicate");
  const batch = (state.ideas || []).find((b) => b.source === source);
  const ideas = (batch?.ideas || []).filter((i) => allIdeas || source !== "radar" || i.top);
  const projects = useMemo(
    () =>
      [...state.projects]
        .filter((p) => view === "home" || (filter === "all" ? true : filter === "done" ? p.status === "complete" : p.status !== "complete"))
        .filter((p) => view === "home" || `${p.title} ${p.brief}`.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")))
        // Início: o que mexeu por último. Biblioteca: ordem de criação, mais novo primeiro, para não embaralhar ao editar.
        .sort((a, b) => (view === "home" ? String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)) : String(b.createdAt || "").localeCompare(String(a.createdAt || "")))),
    [state.projects, search, filter, view],
  );
  const visible = view === "home" ? projects.slice(0, 3) : showAll || search ? projects : projects.slice(0, 8);
  // Na Biblioteca os projetos aparecem agrupados pelo dia em que foram criados.
  const groups = view === "home" ? [{ label: "", items: visible }] : visible.reduce((list, p) => {
    const label = createdDay(p.createdAt);
    if (list.at(-1)?.label === label) list.at(-1).items.push(p);
    else list.push({ label, items: [p] });
    return list;
  }, []);
  useEffect(() => {
    if (target?.format) {
      setFormat(target.format);
      if (target.format !== "carrossel" && size === 1) setSize(0);
    }
    if (target?.source) { setSource(target.source); setTool(target.source === "modelador" ? "modelador" : null); }
    // The target is an explicit navigation request, not a reset of the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.n]);
  const archName = architectures.find((a) => a.id === architectureId)?.name || "Automático";
  const useIdea = (idea) => {
    onShowHome();
    setFormat("carrossel");
    setText(
      [idea.hook || idea.theme, idea.theme && idea.hook && `Tema: ${idea.theme}`, idea.deliverable && `Entrega: ${idea.deliverable}`, idea.connection && `Conexão com a oferta: ${idea.connection}`]
        .filter(Boolean)
        .join("\n"),
    );
    setArchitectureId(architectures.find((a) => a.name === idea.architecture)?.id || "");
    setTimeout(() => { composerRef.current?.focus(); composerRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, 0);
  };
  const create = async () => {
    if (creating || importingProduct || (ugc && !persona)) return;
    if (!text.trim()) {
      composerRef.current?.focus();
      return;
    }
    setCreating(true);
    try {
      const project = await request("createProject", {
        title: firstLine(text) || FORMAT_LABEL[format],
        brief: text.trim(),
        format,
        style: format === "carrossel" ? style : "ia",
        goal: format === "carrossel" ? goal : "",
        cardCount: size,
        architectureId: format === "carrossel" ? architectureId : "",
        editorialLine: more ? editorialLine.trim() : "",
        visualConcept: more ? visualConcept.trim() : "",
        attachments: format === "carrossel" ? attachments : [],
        language,
        ...(ugc && {
          ...(selectedAvatar ? { persona: selectedAvatar.id } : {}),
          ...(productImage ? { productAsset: productImage.dataUrl } : { productLink: productLink.trim() }),
        }),
      });
      setPickedLanguage(null);
      if (connected) await request("generatePlan", { id: project.id }).catch(() => {});
      setText("");
      setAttachments([]);
      if (ugc) {
        setPickedPersona("");
        setProductLink("");
        setProductImage(null);
      }
      onOpen(project.id);
    } catch {
    } finally {
      setCreating(false);
    }
  };
  const menu = (key, label, value, options, onPick) => (
    <div className="pop-anchor">
      <button type="button" className="pill" aria-haspopup="true" aria-expanded={pop.open === key} onClick={() => pop.toggle(key)}>
        <i>{label}</i> {value} <ChevronDown size={14} />
      </button>
      {pop.open === key && (
        <div className="popover" role="menu">
          {options.map(([v, l, d]) => (
            <button
              key={String(v)}
              type="button"
              role="menuitemradio"
              className="opt"
              aria-checked={l === value || v === value}
              onClick={() => {
                onPick(v);
                pop.setOpen(null);
              }}
            >
              <b>{l}</b>
              {d && <small>{d}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  // Imagens do carrossel: referência ou algo que deve aparecer num card (produto, logo, print).
  const attach = async () => {
    try {
      const ref = await request("importReference");
      if (ref?.dataUrl) setAttachments((list) => [...list, { name: ref.name, dataUrl: ref.dataUrl }].slice(0, 6));
    } catch {}
  };
  const attachProduct = async () => {
    setImportingProduct(true);
    try {
      const ref = await request("importReference");
      if (ref?.dataUrl) {
        setProductImage(ref);
        setProductLink("");
      }
    } catch {
    } finally {
      setImportingProduct(false);
    }
  };
  const addImage = async () => {
    try {
      const ref = await request("importReference");
      if (ref?.dataUrl) setImages((list) => [...list, { name: ref.name, dataUrl: ref.dataUrl }].slice(0, 4));
    } catch {}
  };
  const useReference = (item, dataUrl) => {
    const result = replaceReferenceAttachment(attachments, item, dataUrl);
    if (!result.added) {
      setFormat("carrossel");
      onShowHome();
      onNotice("Você já tem 6 anexos manuais. Remova um para trocar a referência.");
      return;
    }
    setAttachments(result.attachments);
    setFormat("carrossel");
    setStyle("ia");
    onShowHome();
    onNotice(`Referência ${item.sourceId} anexada. Seu tema foi preservado.`);
    setTimeout(() => composerRef.current?.focus(), 50);
  };
  if (view === "references") {
    return (
      <Suspense fallback={<div className="page"><p className="page-sub" role="status">Abrindo referências…</p></div>}>
        <References onUse={useReference} request={request} onImport={onImportReferences} importing={referenceImporting} revision={referenceRevision} />
      </Suspense>
    );
  }
  return (
    <div className={`page home-page ${view === "home" ? "calm-home" : view === "ideas" ? "radar-content" : ""}`} ref={pop.ref}>
      {view !== "ideas" && <div className="home-intro">
        <div>{view === "home" && <span className="eyebrow">SEU ESTÚDIO DE CONTEÚDO</span>}<h1 className="page-title">{({ home: "O que vamos criar hoje?", library: "Seus conteúdos", rhythm: "Resultados e próximos conteúdos", calendar: "Publicações agendadas" })[view] || "O que vamos criar hoje?"}</h1></div>
        {view === "home" ? <button className="ghost-btn discovery-entry" onClick={onDiscover}><Compass size={17} />O que posso fazer no Carrossell?</button> : <button className="ghost-btn" onClick={onShowHome}>Voltar ao início<ArrowRight size={16} /></button>}
      </div>}
      <section className="composer" aria-label="Criar" hidden={view !== "home"}>
        <label className="composer-label" htmlFor="home-topic">Sobre o que é seu próximo conteúdo?</label>
        <Grow
          id="home-topic"
          inputRef={composerRef}
          aria-label="Tema ou ideia"
          placeholder={PLACEHOLDER[format]}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) create();
          }}
        />
        <div className="composer-formatbar">
          <div className="home-formats" role="tablist" aria-label="Formato do conteúdo">
            <button role="tab" aria-selected={format === "carrossel"} onClick={() => setFormat("carrossel")}>Carrossel</button>
            <button role="tab" aria-selected="false" onClick={onStories}>Stories</button>
            <button role="tab" aria-selected={format === "material"} onClick={() => { setFormat("material"); if (size === 1) setSize(0); }}>Material gratuito</button>
          </div>
          <button className="ghost-btn" aria-expanded={adjustments} aria-controls="composer-adjustments" onClick={() => { setAdjustments(!adjustments); pop.setOpen(null); }}><SlidersHorizontal size={16} />Ajustes{language !== (state.settings?.language === "es" ? "es" : "pt-BR") && <span className="composer-language"> · {contentLanguageLabel(language)}</span>}</button>
        </div>
        <div className="row composer-adjustments" id="composer-adjustments" hidden={!adjustments}>
          {menu("language", "Idioma", contentLanguageLabel(language), CONTENT_LANGUAGE_OPTIONS, setPickedLanguage)}
          {menu("format", "Formato", FORMAT_LABEL[format], FORMATS, (next) => {
            setFormat(next);
            if (next !== "carrossel" && size === 1) setSize(0);
          })}
          {format === "carrossel" && menu("style", "Estilo", STYLE_LIST.find((s) => s[0] === style)[1], STYLE_LIST, setStyle)}
          {format === "carrossel" && goals.length > 0 && menu("goal", "Objetivo", goal || "Livre", [["", "Livre", "Sem objetivo específico"], ...goals.map((g) => [g, g, ""])], setGoal)}
          {menu("size", "Tamanho", size ? unit(format, size) : "Automático", SIZES.filter(([v]) => format === "carrossel" || v !== 1).map(([v, l, d]) => [v, v ? unit(format, v) : l, d]), setSize)}
          {format === "carrossel" && architectures.length > 0 &&
            menu("arch", "Tipo", archName, [["", "Automático", "O Carrossell escolhe a arquitetura"], ...architectures.map((a) => [a.id, a.name, a.useWhen])], setArchitectureId)}
          {format === "carrossel" && (
            <button type="button" className="pill" aria-pressed={more} onClick={() => setMore(!more)}>
              {more ? "Menos opções" : "Mais opções"}
            </button>
          )}
        </div>
        {adjustments && more && format === "carrossel" && (
          <div className="composer-more">
            <label className="fld">
              <span>
                Linha editorial <small>opcional</small>
              </span>
              <Grow value={editorialLine} maxLength={600} placeholder="Vazio: o Carrossell sugere" onChange={(e) => setEditorialLine(e.target.value)} />
            </label>
            <label className="fld">
              <span>
                Mascote, desenho ou efeito <small>opcional</small>
              </span>
              <Grow value={visualConcept} maxLength={600} placeholder="Vazio: o Carrossell sugere pelo Design Kit" onChange={(e) => setVisualConcept(e.target.value)} />
            </label>
          </div>
        )}
        {ugc && (
          <div className="composer-more">
            <div className="fld">
              <label className="fld">
                <span>Avatar salvo</span>
                <select value={selectedAvatar?.id || ""} onChange={(e) => setPickedPersona(e.target.value)} disabled={!personas.length || creating}>
                  <option value="" disabled={!defaultAvatar}>{defaultAvatar ? "Avatar ativo para UGC" : "Selecione um avatar salvo"}</option>
                  {personas.map((p) => <option key={p.id} value={p.id} data-user-text>{p.nome}</option>)}
                </select>
              </label>
              {!selectedAvatar && defaultAvatar && <span className="hint" data-user-text>{defaultAvatar.nome}</span>}
              {!personas.length && (
                <button type="button" className="link-btn" onClick={() => onBrand("personas")}>
                  Abrir biblioteca de avatares
                </button>
              )}
            </div>
            <div className="fld">
              <label className="fld">
                <span>Link do produto</span>
                <input
                  type="url"
                  value={productLink}
                  onChange={(e) => { setProductLink(e.target.value); setProductImage(null); }}
                  disabled={importingProduct || creating}
                />
              </label>
              {productImage ? (
                <div className="row">
                  <span className="hint" data-user-text>{productImage.name}</span>
                  <button type="button" className="link-btn" disabled={creating} onClick={() => setProductImage(null)}>Remover imagem</button>
                </div>
              ) : (
                <button type="button" className="link-btn" disabled={importingProduct || creating} onClick={attachProduct}>Enviar imagem do produto</button>
              )}
            </div>
          </div>
        )}
        <div className="composer-foot">
          {format === "carrossel" && (
            <div className="attach-row">
              <button type="button" className="ghost-btn" aria-label="Anexar foto de referência ou o que você quer que vá no carrossel" onClick={attach} disabled={attachments.length >= 6}>
                <ImagePlus size={16} /> Anexar
              </button>
              {attachments.length > 0 && (
                <div className="attach-list" aria-label="Imagens anexadas">
                  {attachments.map((img, i) => (
                    <figure key={`${img.name}-${i}`} title={img.name}>
                      <img src={img.dataUrl} alt={img.name} />
                      <button type="button" aria-label={`Remover ${img.name}`} onClick={() => setAttachments((l) => l.filter((_, j) => j !== i))}>
                        <X size={12} />
                      </button>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          )}
          <span className="spacer" />
          <button className="btn primary" disabled={creating || !text.trim() || (ugc && (!persona || importingProduct))} onClick={create} title="Ctrl + Enter">
            {creating ? <Spinner /> : <ArrowRight size={16} />}
            {creating ? "Criando…" : format === "carrossel" ? "Criar carrossel" : format === "material" ? "Criar material" : "Criar apresentação"}
          </button>
          {!connected && (
            <p className="hint">
              Conecte sua conta ChatGPT no menu do avatar para o Carrossell escrever e gerar as artes, ou{" "}
              <button type="button" className="link-btn" style={{ font: "inherit", fontWeight: 600, display: "inline" }} onClick={onAgents}>
                gere pelo Claude ou pelo Gemini
              </button>
              .
            </p>
          )}
        </div>
      </section>
      {view === "home" && pendingReviews > 0 && <button className="home-review-link" type="button" onClick={() => onView("review")}>
        <CheckSquare size={16} aria-hidden="true" />
        <span>{pendingReviews} {pendingReviews === 1 ? "carrossel" : "carrosséis"} para revisar</span>
        <ArrowRight size={16} aria-hidden="true" />
      </button>}
      {view === "calendar" && <><InstagramSummary state={state} request={request} onNotice={onNotice} onOpen={onInstagram} /><section className="section" aria-label="Conteúdos agendados">{state.projects.filter((project) => project.schedule).map((project) => <button className="btn scheduled-project" key={project.id} onClick={() => onOpen(project.id)}><span>{project.title}<small>{new Date(project.schedule.at).toLocaleString(formatLocale())} · {({ scheduled: "Agendado", late: "Atrasado", failed: "Não saiu", partial: "Publicado em parte", published: "Publicado" })[project.schedule.status] || project.schedule.status}</small></span><ArrowRight size={16} /></button>)}{!state.projects.some((project) => project.schedule) && <p className="hint">Nenhum conteúdo agendado neste perfil. Abra um carrossel pronto para escolher a data e as contas.</p>}</section></>}
      <div className="home-grid goal-workspace" hidden={!["ideas", "rhythm"].includes(view)}>
        <section className="section" aria-label="Ideias" hidden={view !== "ideas"}>
          <div className="section-head">
            <h2>Ideias para testar</h2>
            <div className="seg" style={{ margin: 0 }} role="tablist">
              {SOURCES.map(([k, l]) => (
                <button key={k} role="tab" aria-selected={source === k} aria-pressed={source === k} onClick={() => setSource(k)}>
                  {l}
                </button>
              ))}
            </div>
            <span className="spacer" />
            {source === "radar" && batch && (
              <button className="ghost-btn" onClick={() => setAllIdeas(!allIdeas)}>
                {allIdeas ? "Só Top 10" : `Ver todas (${batch.ideas.length})`}
              </button>
            )}
            {source !== "replicador" && (
              <button className="btn small" disabled={ideaBusy} onClick={() => setTool(tool === source ? null : source)}>
                {source === "radar" ? <Radar size={15} /> : <ScanSearch size={15} />}
                {source === "radar" ? "Gerar pautas" : "Modelar referência"}
              </button>
            )}
          </div>
          {tool === "radar" && source === "radar" && (
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                setTool(null);
                request("radar", { focus: focus.trim() }).catch(() => {});
              }}
            >
              <label className="fld">
                <span>
                  Foco desta rodada <small>opcional</small>
                </span>
                <input value={focus} maxLength={300} placeholder="Ex.: dúvidas de quem está começando" onChange={(e) => setFocus(e.target.value)} />
              </label>
              <div className="row">
                <span className="hint">30 pautas a partir do seu Contexto da Marca, com as 10 mais fortes marcadas.</span>
                <span className="spacer" />
                <button className="btn small primary" disabled={!connected}>
                  Gerar 30 pautas
                </button>
              </div>
            </form>
          )}
          {tool === "modelador" && source === "modelador" && (
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                setTool(null);
                request("modelReference", { text: reference.trim(), references: images }).catch(() => {});
              }}
            >
              <label className="fld">
                <span>Referência que performou bem</span>
                <Grow value={reference} placeholder="Cole o texto dos cards ou descreva o post. O Carrossell copia o motivo, não o conteúdo." onChange={(e) => setReference(e.target.value)} />
              </label>
              <div className="row">
                <button type="button" className="btn small" onClick={addImage} disabled={images.length >= 4}>
                  <ImagePlus size={15} /> Anexar print
                </button>
                <div className="attach-list">
                  {images.map((img, i) => (
                    <figure key={`${img.name}-${i}`}>
                      <img src={img.dataUrl} alt={img.name} />
                      <button type="button" aria-label={`Remover ${img.name}`} onClick={() => setImages((l) => l.filter((_, j) => j !== i))}>
                        <X size={12} />
                      </button>
                    </figure>
                  ))}
                </div>
                <span className="spacer" />
                <button className="btn small primary" disabled={!connected || (!reference.trim() && !images.length)}>
                  Modelar sem copiar
                </button>
              </div>
            </form>
          )}
          {ideaBusy && (
            <div className="work-strip" role="status">
              <Spinner />
              <span>{working === "modelador" ? "Analisando a referência…" : working === "replicador" ? "Replicando o vencedor…" : "Gerando pautas…"} Leva um ou dois minutos.</span>
              <button className="ghost-btn" onClick={() => request("cancelWork").catch(() => {})}>
                <Square size={12} /> Parar
              </button>
            </div>
          )}
          {ideas.length ? (
            <div className="idea-list">
              {ideas.map((idea) => (
                <div className="idea" key={idea.id}>
                  <div className="idea-top">
                    <button className="title" aria-expanded={openIdea === idea.id} onClick={() => setOpenIdea(openIdea === idea.id ? null : idea.id)}>
                      {idea.hook || idea.theme}
                    </button>
                    {idea.top && <span className="chip accent">Top 10</span>}
                    {idea.group && !["Radar", "Modelador"].includes(idea.group) && <span className="chip">{idea.group}</span>}
                    {idea.architecture && <span className="chip">{idea.architecture}</span>}
                    <button className="btn small" onClick={() => useIdea(idea)}>
                      Usar
                    </button>
                  </div>
                  {openIdea === idea.id && (
                    <div className="idea-more">
                      <div>
                        <b>Por que para</b>
                        {idea.why || idea.theme}
                      </div>
                      <div>
                        <b>Entrega</b>
                        {idea.deliverable || "—"}
                      </div>
                      {idea.reason && (
                        <div style={{ gridColumn: "1 / -1" }}>
                          <b>{idea.top ? "Por que testar primeiro" : "O que preserva"}</b>
                          {idea.reason}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            !ideaBusy && (
              <div className="empty-state">
                <span>
                  {source === "radar"
                    ? "O Radar lê o seu Contexto da Marca e sugere 30 pautas."
                    : source === "modelador"
                      ? "Cole um post que funcionou e o Carrossell cria 10 pautas no mesmo princípio."
                      : "Registre o resultado de um carrossel para gerar variações do vencedor."}
                </span>
                {source !== "replicador" && (
                  <button className="btn small primary" disabled={!connected} onClick={() => (source === "radar" ? request("radar", {}).catch(() => {}) : setTool("modelador"))}>
                    {source === "radar" ? "Gerar minhas pautas" : "Modelar referência"}
                  </button>
                )}
              </div>
            )
          )}
        </section>
        <div className="section" hidden={view !== "rhythm"}>
          <section className="card-box week" aria-label="Meta da semana">
            <div className="week-top">
              <Ring value={data.publishedThisWeek} goal={data.goal} />
              <div>
                <b>
                  {data.publishedThisWeek} de {data.goal} publicados
                </b>
                <span className="hint">Meta desta semana</span>
              </div>
              <div className="stepper">
                <button className="icon-only" aria-label="Diminuir meta" onClick={() => request("saveSettings", { weeklyGoal: Math.max(1, data.goal - 1) }).catch(() => {})}>
                  <Minus size={16} />
                </button>
                <button className="icon-only" aria-label="Aumentar meta" onClick={() => request("saveSettings", { weeklyGoal: Math.min(50, data.goal + 1) }).catch(() => {})}>
                  <Plus size={16} />
                </button>
              </div>
            </div>
            {data.pending.slice(0, 3).map((p) => (
              <div className="pending-item" key={p.id}>
                <div className="pending-row">
                  {p.slides[0]?.image ? <img src={p.slides[0].image} alt="" /> : <span className="thumb-ph" />}
                  <div>
                    <b>{p.title}</b>
                    <br />
                    <span className="hint">Publicado em {new Date(p.publishedAt).toLocaleDateString("pt-BR")} · já dá para medir</span>
                  </div>
                  {measuring !== p.id && (
                    <button className="btn small" onClick={() => setMeasuring(p.id)}>
                      Registrar
                    </button>
                  )}
                </div>
                {measuring === p.id && (
                  <Measure
                    project={p}
                    request={request}
                    onDone={(msg) => {
                      setMeasuring(null);
                      if (msg) onNotice(msg);
                    }}
                  />
                )}
              </div>
            ))}
            {data.winners.length > 0 && (
              <div className="pending-item">
                <span className="hint">
                  <Trophy size={13} /> Seus melhores resultados
                </span>
                <div className="winners">
                  {data.winners.slice(0, 3).map((w) => (
                    <div className="winner" key={w.id}>
                      <span>{w.title}</span>
                      <em>
                        {w.results.saves} salv. · {w.results.comments} com.
                      </em>
                      {w.aboveAverage && (
                        <button
                          className="link-btn"
                          disabled={!connected || ideaBusy}
                          onClick={() => {
                            setSource("replicador");
                            onView("ideas");
                            request("replicate", { id: w.id }).catch(() => {});
                          }}
                        >
                          Replicar
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {!data.pending.length && !data.winners.length && <p className="hint">Marque um carrossel como publicado e, em 2 ou 3 dias, registre o resultado aqui.</p>}
          </section>
        </div>
      </div>
      <section className={`section ${view === "home" ? "home-recent" : ""}`} aria-label="Seus projetos" hidden={!["home", "library"].includes(view)}>
        <div className="section-head">
          <h2>{view === "home" ? "Continue de onde parou" : "Biblioteca"}</h2>
          {view !== "home" && <span className="meta">{state.projects.length}</span>}
          <span className="spacer" />
          {view === "home" && <button className="ghost-btn" onClick={() => onView("library")}>Ver conteúdos<ArrowRight size={16} /></button>}
          <div className="lib-tools" hidden={view === "home"}>
            <div className="seg" style={{ margin: 0 }}>
              {[
                ["all", "Todos"],
                ["open", "Em criação"],
                ["done", "Prontos"],
              ].map(([k, l]) => (
                <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                  {l}
                </button>
              ))}
            </div>
            <label className="search-box">
              <Search size={15} />
              <input aria-label="Buscar projetos" placeholder="Buscar" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
          </div>
        </div>
        {visible.length ? (
          groups.map((group) => (
          <div className="lib-day" key={group.label || "recentes"}>
          {group.label && <h3 className="lib-day-title">{group.label}</h3>}
          <div className="lib-grid">
            {group.items.map((p) => {
              const cover = p.slides?.[0]?.image;
              return (
                <article className="lib-item" key={p.id}>
                  <button className="lib-open" aria-label={`Abrir ${p.title}`} onClick={() => onOpen(p.id)}>
                    <div className={`lib-cover ${p.format && p.format !== "carrossel" ? "doc" : ""}`}>{cover ? <img src={cover} alt="" /> : <span className="ph" data-user-text>{p.title}</span>}</div>
                    <b>{p.title}</b>
                    <small>
                      {p.format !== "carrossel" && <span className="chip">{FORMAT_LABEL[p.format]}</span>}
                      {p.madeBy && <span className="chip" title="Criado por um agente pela CLI">{AGENT_NAMES[p.madeBy.toLowerCase()] || "Agente"}</span>}
                      {["planning", "generating"].includes(p.status) && <Spinner />}
                      {p.publishedAt ? "Publicado" : statusLabels[p.status] || "Rascunho"} · {unit(p.format || "carrossel", p.slides?.length || 0)}
                    </small>
                  </button>
                  <div className="lib-menu pop-anchor">
                    <button className="icon-only" aria-label={`Ações para ${p.title}`} onClick={() => pop.toggle(`lib-${p.id}`)}>
                      <MoreHorizontal size={16} />
                    </button>
                    {pop.open === `lib-${p.id}` && (
                      <div className="popover right">
                        <button
                          className="opt"
                          onClick={async () => {
                            pop.setOpen(null);
                            try {
                              const copy = await request("duplicate", { id: p.id });
                              if (copy?.id) onOpen(copy.id);
                            } catch {}
                          }}
                        >
                          <b>
                            <Copy size={15} /> Duplicar
                          </b>
                        </button>
                        <button
                          className="opt"
                          onClick={() => {
                            pop.setOpen(null);
                            setDeleting(p);
                          }}
                        >
                          <b>
                            <Trash2 size={15} /> Excluir
                          </b>
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          </div>
          ))
        ) : (
          <div className="empty-state">{search ? "Nenhum projeto com esse nome." : "Seus carrosséis e PDFs aparecem aqui."}</div>
        )}
        {view !== "home" && !showAll && !search && projects.length > 8 && (
          <button className="ghost-btn" style={{ justifySelf: "center" }} onClick={() => setShowAll(true)}>
            Ver todos os {projects.length} projetos
          </button>
        )}
      </section>
      {deleting && (
        <Dialog title="Excluir este projeto?" eyebrow="SEUS PROJETOS" onClose={() => setDeleting(null)}>
          <p className="dialog-copy">“{deleting.title}” será removido deste computador.</p>
          <div className="dialog-footer">
            <button className="btn" onClick={() => setDeleting(null)}>
              Manter
            </button>
            <button
              className="btn primary"
              onClick={async () => {
                try {
                  await request("delete", { id: deleting.id });
                  setDeleting(null);
                  onNotice("Projeto excluído.");
                } catch {}
              }}
            >
              Excluir
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
