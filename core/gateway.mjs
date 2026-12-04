import { randomUUID } from 'node:crypto';
import { threadInstructions } from './codex.mjs';
import { pngBytes } from './store.mjs';

// Gateway próprio no padrão OpenAI (OpenRouter, OpenCode Zen, LiteLLM, Azure com proxy, etc.).
// Texto: POST {base}/chat/completions. Imagem: {base}/images/generations ou /images/edits; se o
// gateway não tiver esses endereços (caso do OpenRouter), pede a imagem pelo chat com modalities.
// A chave fica cifrada no cofre do sistema e nunca vai para o estado da janela, para a CLI nem para mensagens de erro.
const LOCAL_HOSTS=new Set(['localhost','127.0.0.1','[::1]']);
const IMAGE_SIZE='1024x1536';
const MAX_PROMPT=32000;

export function gatewayBase(raw){
  let url;try{url=new URL(String(raw||'').trim());}catch{throw new Error('Endereço do gateway inválido. Exemplo: https://openrouter.ai/api/v1');}
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&LOCAL_HOSTS.has(url.hostname)))throw new Error('Use um endereço https:// (http só para gateway local, como http://localhost).');
  if(url.username||url.password||url.search||url.hash)throw new Error('Informe só o endereço base do gateway, sem usuário, senha ou parâmetros.');
  return url.href.replace(/\/+$/,'').replace(/\/chat\/completions$/,'');
}
const modelName=(raw,label)=>{const v=String(raw||'').trim();if(v.length>200||/\s/.test(v))throw new Error(`Nome do ${label} inválido.`);return v;};

export function cleanJsonText(text){return String(text||'').replace(/<think>[\s\S]*?<\/think>/gi,'').trim();}
function messageText(content){if(typeof content==='string')return content;if(Array.isArray(content))return content.map(p=>typeof p==='string'?p:p?.text||'').join('');return '';}

export class GatewayClient {
  // userAgent: o OpenCode pede que o app se identifique pelo próprio nome, não pelo da biblioteca HTTP.
  constructor({secrets,fetch:fetcher=globalThis.fetch,toPng=bytes=>bytes,userAgent='Carrossell'}){this.secrets=secrets;this.fetch=fetcher;this.toPng=toPng;this.userAgent=userAgent;this.active=null;this.opening=null;}
  config(){const c=this.secrets.gateway?.()||null;return c&&typeof c==='object'?c:null;}
  ready(){const c=this.config();return Boolean(c?.url&&c?.model&&this.secrets.hasGatewayKey?.());}
  enabled(){return Boolean(this.config()?.enabled)&&this.ready();}
  // Resumo para a tela: nunca inclui a chave.
  summary(){const c=this.config();return {configured:this.ready(),enabled:this.enabled(),url:c?.url||'',model:c?.model||'',imageModel:c?.imageModel||'',hasKey:Boolean(this.secrets.hasGatewayKey?.())};}
  get status(){const c=this.config()||{};let host='';try{host=new URL(c.url).host;}catch{}return {account:{connected:this.ready(),label:`Gateway próprio${host?' · '+host:''}`},models:c.model?[{id:c.model,name:c.model}]:[],...(c.model?{model:c.model}:{})};}
  async start(){return this.status;}
  async save({url,model,imageModel='',key='',enabled=true}={}){
    const next={url:gatewayBase(url),model:modelName(model,'modelo'),imageModel:modelName(imageModel,'modelo de imagem'),enabled:Boolean(enabled)};
    if(!next.model)throw new Error('Informe o nome do modelo.');
    const fresh=String(key||'').trim();
    if(!fresh&&!this.secrets.hasGatewayKey())throw new Error('Informe a chave de API do gateway.');
    if(fresh)await this.secrets.setGatewayKey(fresh);
    await this.secrets.saveGateway(next);
    return this.summary();
  }
  async setEnabled(enabled){const c=this.config();if(!c)throw new Error('Configure o gateway primeiro.');await this.secrets.saveGateway({...c,enabled:Boolean(enabled)});return this.summary();}
  async remove(){await this.cancel();await this.secrets.clearGateway();return this.summary();}
  // Esconde a chave salva e qualquer coisa parecida com chave ou endereço antes de mostrar o erro.
  scrub(text,key){let out=String(text||'');if(key)out=out.split(key).join('[oculto]');return out.replace(/(?:sk-[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_.-]{20,}|Bearer\s+\S+)/gi,'[oculto]').replace(/https?:\/\/\S+/g,'[endereço omitido]').slice(0,300);}
  httpError(status,body,key){
    if(status===401||status===403)return new Error('O gateway recusou a chave de API. Confira a chave nas configurações do gateway.');
    if(status===402)return new Error('O gateway informou falta de crédito na conta. Confira o saldo no gateway.');
    if(status===404)return new Error('O gateway não encontrou o endereço ou o modelo. Confira a URL base e o nome do modelo.');
    if(status===429)return new Error('O gateway informou limite de uso atingido. Aguarde e tente de novo.');
    let detail='';try{const j=JSON.parse(body);detail=j?.error?.message||j?.message||'';}catch{detail=body;}
    return new Error(`O gateway respondeu com erro ${status}${detail?': '+this.scrub(detail,key):'.'}`);
  }
  async call(path,{json,form,signal,key,session}){
    // x-opencode-session: o OpenCode recusa pedidos sem ele (400 MissingSessionID); os outros gateways ignoram.
    const c=this.config();const headers={Authorization:`Bearer ${key}`,'User-Agent':this.userAgent,...(session?{'x-opencode-session':session}:{})};if(json)headers['Content-Type']='application/json';
    let response;
    try{response=await this.fetch(`${c.url}${path}`,{method:'POST',headers,body:json?JSON.stringify(json):form,signal});}
    catch(error){if(signal?.aborted)throw error;throw new Error('Não foi possível falar com o gateway. Confira a URL base e a internet.');}
    const body=await response.text();
    if(!response.ok){const error=this.httpError(response.status,body,key);error.status=response.status;throw error;}
    try{return JSON.parse(body);}catch{throw new Error('O gateway devolveu uma resposta que não é JSON.');}
  }
  userContent(prompt,references){const refs=references.filter(u=>/^(?:data:image\/|https:\/\/)/.test(String(u||''))).slice(0,6);return refs.length?[{type:'text',text:prompt},...refs.map(url=>({type:'image_url',image_url:{url}}))]:prompt;}
  async text({prompt,references,outputSchema,locale,signal,key,session}){
    const c=this.config();const {baseInstructions,developerInstructions}=threadInstructions({textOnly:true,locale});
    const system=`${baseInstructions}\n${developerInstructions}`;
    const messages=extra=>[{role:'system',content:extra?`${system}\n${extra}`:system},{role:'user',content:this.userContent(prompt,references)}];
    let data;
    if(outputSchema){
      // Nem todo modelo aceita json_schema estrito; na recusa, repete pedindo o JSON pelo texto.
      try{data=await this.call('/chat/completions',{signal,key,session,json:{model:c.model,messages:messages(),response_format:{type:'json_schema',json_schema:{name:'resposta',strict:true,schema:outputSchema}}}});}
      catch(error){if(error.status!==400&&error.status!==422)throw error;data=await this.call('/chat/completions',{signal,key,session,json:{model:c.model,messages:messages(`Responda APENAS com um objeto JSON válido, sem texto antes ou depois, seguindo este JSON Schema:\n${JSON.stringify(outputSchema)}`)}});}
    }else data=await this.call('/chat/completions',{signal,key,session,json:{model:c.model,messages:messages()}});
    const text=cleanJsonText(messageText(data?.choices?.[0]?.message?.content));
    if(!text)throw new Error('O gateway não devolveu texto. Confira se o modelo responde por chat.');
    return text;
  }
  async bytesFrom(item,signal){
    const b64=item?.b64_json||(typeof item==='string'?item:'')||item?.image_url?.url||item?.url||'';
    const data=/^data:image\/[a-z+]+;base64,/i.exec(b64);
    if(data||(!/^https?:/i.test(b64)&&b64))return Buffer.from(data?b64.slice(data[0].length):b64,'base64');
    if(/^https:\/\//i.test(b64)){const r=await this.fetch(b64,{signal});if(!r.ok)throw new Error('Não foi possível baixar a imagem gerada pelo gateway.');return Buffer.from(await r.arrayBuffer());}
    throw new Error('O gateway não devolveu uma imagem.');
  }
  async image({prompt,references,signal,key,session}){
    const c=this.config();if(!c.imageModel)throw new Error('O gateway está configurado só para texto. Informe um modelo de imagem nas configurações do gateway para gerar artes.');
    const text=String(prompt).slice(0,MAX_PROMPT);const refs=references.filter(u=>/^data:image\//.test(String(u||''))).slice(0,6);
    let item;
    try{
      if(refs.length){
        const form=new FormData();form.append('model',c.imageModel);form.append('prompt',text);form.append('size',IMAGE_SIZE);form.append('n','1');
        refs.forEach((u,i)=>{const [head,b64]=u.split(',');const type=/data:([^;]+)/.exec(head)?.[1]||'image/png';form.append(refs.length>1?'image[]':'image',new Blob([Buffer.from(b64,'base64')],{type}),`ref-${i+1}.${type.split('/')[1]||'png'}`);});
        item=(await this.call('/images/edits',{signal,key,session,form}))?.data?.[0];
      }else item=(await this.call('/images/generations',{signal,key,session,json:{model:c.imageModel,prompt:text,n:1,size:IMAGE_SIZE}}))?.data?.[0];
    }catch(error){
      if(![404,405].includes(error.status))throw error;
      // OpenRouter e parecidos: imagem pelo chat, com modalities.
      const data=await this.call('/chat/completions',{signal,key,session,json:{model:c.imageModel,modalities:['image','text'],messages:[{role:'user',content:this.userContent(text,refs)}]}});
      item=data?.choices?.[0]?.message?.images?.[0];
    }
    const bytes=await this.bytesFrom(item,signal);
    return pngBytes(await this.toPng(bytes));
  }
  async run({prompt,references=[],outputSchema,timeout=15*60000,textOnly=false,locale='pt-BR'}){
    if(this.active)throw new Error('Já existe uma operação em andamento.');
    if(!this.ready())throw new Error('Configure o gateway (URL, chave e modelo) para gerar.');
    const controller=new AbortController();this.active=controller;const timer=setTimeout(()=>controller.abort('timeout'),timeout);
    const key=this.secrets.getGatewayKey();
    try{
      if(!key)throw new Error('Não foi possível ler a chave do gateway. Salve a chave de novo.');
      const c=this.config(),signal=controller.signal,session=`ses_${randomUUID().replace(/-/g,'')}`;
      if(!textOnly&&!outputSchema)return {text:'',images:[await this.image({prompt,references,signal,key,session})],model:c.imageModel};
      return {text:await this.text({prompt,references,outputSchema,locale,signal,key,session}),images:[],model:c.model};
    }catch(error){
      if(controller.signal.aborted)throw new Error(controller.signal.reason==='timeout'?'A geração excedeu o tempo de espera. Tente novamente.':'Operação cancelada.');
      throw new Error(this.scrub(error?.message||error,key)||'Falha no gateway.');
    }finally{clearTimeout(timer);if(this.active===controller)this.active=null;}
  }
  async test(){const result=await this.run({prompt:'Teste de conexão do Carrossell. Responda {"ok": true}.',outputSchema:{type:'object',additionalProperties:false,required:['ok'],properties:{ok:{type:'boolean'}}},textOnly:true,timeout:60000});JSON.parse(result.text.replace(/^```(?:json)?\s*|\s*```$/g,''));return {ok:true,model:result.model};}
  async cancel(){this.active?.abort('cancel');}
}

// Escolhe quem atende os pedidos: o gateway quando ativado, senão a conta ChatGPT (padrão).
export class AiRouter {
  constructor({codex,gateway}){this.codex=codex;this.gateway=gateway;}
  current(){return this.gateway.enabled()?this.gateway:this.codex;}
  get status(){return {...this.current().status,chatgpt:this.codex.status.account,gateway:this.gateway.summary()};}
  get opening(){return this.current().opening;}
  start(){return this.codex.start();}
  get active(){return this.codex.active||this.gateway.active;}
  // Gateway só de texto (ex.: plano OpenCode Go): as artes seguem pela conta ChatGPT.
  run(options){
    const image=!options?.textOnly&&!options?.outputSchema;
    if(this.gateway.enabled()&&image&&!this.gateway.config()?.imageModel){
      if(!this.codex.status?.account?.connected)return Promise.reject(new Error('Seu gateway está configurado só para texto. Para gerar artes, conecte a conta ChatGPT ou informe um modelo de imagem no gateway.'));
      return this.codex.run(options);
    }
    return this.current().run(options);
  }
  async cancel(){await Promise.all([this.codex.cancel(),this.gateway.cancel()]);}
  connect(openBrowser){return this.codex.connect(openBrowser);}
  disconnect(){return this.codex.disconnect();}
  stop(){void this.gateway.cancel();this.codex.stop();}
}
