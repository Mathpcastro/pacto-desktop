import { useState } from "react";
import { Server } from "lucide-react";
import Dialog from "./Dialog.jsx";
import { Spinner } from "../ui.jsx";

// Gateway próprio no padrão OpenAI (OpenRouter, OpenCode, LiteLLM...). Opcional: o ChatGPT segue como padrão.
const EXAMPLES = [
  ["OpenRouter", "https://openrouter.ai/api/v1"],
  ["OpenCode Go (plano)", "https://opencode.ai/inference/go/openai/v1"],
  ["OpenCode Zen", "https://opencode.ai/inference/openai/v1"],
];

export function GatewayMenuSection({ gateway, onOpen }) {
  const label = gateway?.enabled ? `Em uso · ${gateway.model}` : gateway?.configured ? "Configurado · desligado" : "Use OpenRouter, OpenCode ou outro gateway";
  return (
    <button className="opt" type="button" onClick={onOpen}>
      <b><Server size={15} /> Gateway próprio (avançado)</b>
      <small>{label}</small>
    </button>
  );
}

export function GatewayDialog({ gateway = {}, request, isPending, onClose }) {
  const [url, setUrl] = useState(gateway.url || "");
  const [model, setModel] = useState(gateway.model || "");
  const [imageModel, setImageModel] = useState(gateway.imageModel || "");
  const [key, setKey] = useState("");
  const [result, setResult] = useState(null);
  const [problem, setProblem] = useState("");
  const [removing, setRemoving] = useState(false);
  const busy = ["saveGateway", "useGateway", "testGateway", "removeGateway"].some(isPending);
  const act = async (action, args, done) => {
    setProblem("");
    setResult(null);
    try {
      const out = await request(action, args);
      if (done) setResult(done(out));
      return out;
    } catch {
      return null;
    }
  };
  const save = async (event) => {
    event.preventDefault();
    if (!url.trim() || !model.trim() || (!key.trim() && !gateway.hasKey)) {
      setProblem("Preencha a URL base, o modelo e a chave de API.");
      return;
    }
    const out = await act("saveGateway", { url: url.trim(), model: model.trim(), imageModel: imageModel.trim(), key: key.trim(), enabled: true }, () => "Gateway salvo e ativado. Use Testar conexão para conferir.");
    if (out) setKey("");
  };
  return (
    <Dialog title="Gateway próprio" eyebrow="Avançado" onClose={onClose} className="gateway-dialog" localError={problem}>
      <form className="dialog-fields gateway-form" onSubmit={save}>
        <p className="hint" style={{ margin: 0 }}>
          Opcional. Use um gateway no padrão OpenAI (OpenRouter, OpenCode, LiteLLM) no lugar da conta ChatGPT. A conta ChatGPT continua sendo o padrão e volta a valer quando você desliga o gateway.
        </p>
        <p role="status" className="hint" style={{ margin: 0 }}>
          {gateway.enabled ? `Em uso: ${gateway.model}${gateway.imageModel ? ` · imagens: ${gateway.imageModel}` : " · imagens pela conta ChatGPT"}` : gateway.configured ? "Configurado, mas desligado. O app usa a conta ChatGPT." : "Nenhum gateway configurado."}
        </p>
        <label className="fld">
          <span>URL base</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://openrouter.ai/api/v1" spellCheck={false} autoCapitalize="none" autoComplete="off" disabled={busy} />
        </label>
        <div className="row gateway-examples">
          {EXAMPLES.map(([name, value]) => (
            <button key={name} type="button" className="ghost-btn" disabled={busy} onClick={() => setUrl(value)}>{name}</button>
          ))}
        </div>
        <label className="fld">
          <span>Chave de API</span>
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={gateway.hasKey ? "Chave salva. Cole outra só para trocar." : "Cole a chave do gateway"} spellCheck={false} autoCapitalize="none" autoComplete="off" disabled={busy} />
        </label>
        <label className="fld">
          <span>Modelo de texto</span>
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="ex.: openai/gpt-4.1 ou glm-5" spellCheck={false} autoCapitalize="none" autoComplete="off" disabled={busy} />
        </label>
        <label className="fld">
          <span>Modelo de imagem (opcional)</span>
          <input value={imageModel} onChange={(e) => setImageModel(e.target.value)} placeholder="Vazio: as artes continuam pela conta ChatGPT" spellCheck={false} autoCapitalize="none" autoComplete="off" disabled={busy} />
        </label>
        <p className="hint" style={{ margin: 0 }}>A chave fica guardada no cofre do sistema deste computador e não aparece na tela, nos logs nem na CLI.</p>
        {result && <p role="status" className="hint" style={{ margin: 0 }}>{result}</p>}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="btn primary" disabled={busy}>{isPending("saveGateway") ? <><Spinner /> Salvando…</> : "Salvar e usar"}</button>
          {gateway.configured && <button type="button" className="btn" disabled={busy} onClick={() => act("testGateway", {}, (out) => `Conexão funcionando com ${out?.model || "o modelo"}.`)}>{isPending("testGateway") ? <><Spinner /> Testando…</> : "Testar conexão"}</button>}
          {gateway.configured && <button type="button" className="ghost-btn" disabled={busy} onClick={() => act("useGateway", { enabled: !gateway.enabled }, () => gateway.enabled ? "Gateway desligado. O app voltou para a conta ChatGPT." : "Gateway ligado.")}>{gateway.enabled ? "Voltar para o ChatGPT" : "Ligar gateway"}</button>}
          {gateway.configured && (removing
            ? <><button type="button" className="btn small danger" disabled={busy} onClick={async () => { if (await act("removeGateway", {}, () => "Gateway e chave apagados deste computador.")) { setRemoving(false); setUrl(""); setModel(""); setImageModel(""); } }}>Confirmar remoção</button>
              <button type="button" className="ghost-btn" disabled={busy} onClick={() => setRemoving(false)}>Cancelar</button></>
            : <button type="button" className="ghost-btn" disabled={busy} onClick={() => setRemoving(true)}>Remover</button>)}
        </div>
      </form>
    </Dialog>
  );
}
