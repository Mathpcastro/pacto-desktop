import { keepBlock, validateScene } from './ugc.mjs';
import { validatePersona, photoHash, unpackPhoto, findPersona } from './personas.mjs';
import { mkdir, readFile, writeFile, rename, readdir, unlink, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';

// Imagens fora do state.json. Antes cada arte ia em base64 dentro dele, e a biblioteca de quem usa a
// rotina passava de 512 milhões de caracteres: toda gravação falhava com "Invalid string length".
// Agora o state.json guarda só carrossell-imagem://<sha1>.<ext>, e a imagem fica em blobs/. Ao abrir,
// as referências voltam a ser data URLs, então o resto do app não muda. Bibliotecas antigas, com
// base64 dentro, são lidas normalmente e convertidas na próxima gravação.
const BLOB_DIR='blobs';
const BLOB_REF=/^carrossell-imagem:\/\/([a-f0-9]{40}\.(?:png|jpg|webp))$/;
const BLOB_MIME={png:'image/png',jpg:'image/jpeg',webp:'image/webp'};
const DATA_IMAGE=/^data:image\/(png|jpeg|webp);base64,/;
const STATE_BACKUP='state-backup.json';
const readOptional=file=>readFile(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
const digest=value=>createHash('sha1').update(value).digest('hex');
function parseState(raw){
  const data=JSON.parse(raw.toString('utf8'));
  if(!Array.isArray(data?.projects)||data.projects.some(p=>!Array.isArray(p?.slides)))throw new Error('Estado inválido.');
  return data;
}
async function writeAtomic(file, bytes){
  const temp=`${file}-${randomUUID()}.tmp`;
  try{await writeFile(temp,bytes);await rename(temp,file);}
  finally{await unlink(temp).catch(()=>{});}
}
function mapStrings(value,fn){
  if(typeof value==='string')return fn(value);
  if(Array.isArray(value)){for(let i=0;i<value.length;i++)value[i]=mapStrings(value[i],fn);return value;}
  if(value&&typeof value==='object'){for(const key of Object.keys(value))value[key]=mapStrings(value[key],fn);return value;}
  return value;
}
import { zipSync, strToU8, unzlibSync } from 'fflate';
import { STYLES, FORMATS, LAYOUTS } from './templates.mjs';
import { normalizeLocale, normalizeContentLanguage, CONTENT_LANGUAGES } from './i18n.mjs';
import { validArtDirection } from './art-direction.mjs';

export function text(value, max=30000) {
  if (typeof value!=='string'||value.length>max) throw new Error('Campo deve ser texto dentro do limite permitido.');
  return value;
}
const TAG_STOP_WORDS = new Set(
  'a ao aos as com como da das de do dos e em entre eu isso mais na nas no nos o os ou para pela pelo por que se sem sua suas seu seus um uma voce voces nao so ja ainda todo toda todos todas dia dias quem muito pouco esse essa este esta isso aqui ali y la las los el en con del un una the a an and for from in of on to with how your'.split(' ')
);
const TAG_DEFAULTS = {
  en: ['tips', 'carousel', 'content'],
  es: ['consejos', 'carrusel', 'contenido'],
  pt: ['dicas', 'carrossel', 'conteudo'],
};

function tagWords(text) {
  const normalized = text.toLowerCase().replace(/https?:\/\/\S+|@[\w.]+/g, '')
    .normalize('NFD').replace(/\p{M}/gu, '');
  return (normalized.match(/[a-z0-9]+/g) || []).filter(word =>
    word.length >= 2 && /[a-z]/.test(word) && !TAG_STOP_WORDS.has(word));
}

function tiktokCaption({ caption = '', title = '', language }, niche = '') {
  const hashtags = new Set();
  const copy = caption.replace(/https?:\/\/\S+|(?<![\p{L}\p{M}\p{N}_])#[\p{L}\p{M}\p{N}_]+/gu, (match) => {
    if (match[0] !== '#') return match;
    hashtags.add(match);
    return '';
  });
  const paragraph = copy.trim().split(/\n[ \t\r]*\n/, 1)[0].replace(/\s+/g, ' ').replace(/\s+([.!?,;:…])/g, '$1');
  const sentenceEnd = /[.!?…]+["”’»)]*(?=\s|$)/.exec(paragraph);
  let short = sentenceEnd ? paragraph.slice(0, sentenceEnd.index + sentenceEnd[0].length) : paragraph;
  if (short.length > 150) {
    const prefix = short.slice(0, 149).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
    const lastSpace = prefix.lastIndexOf(' ');
    short = (lastSpace > 125 && !/\s/.test(short[prefix.length]) ? prefix.slice(0, lastSpace) : prefix) + '…';
  }
  if (!hashtags.size) {
    // Palavras curtas ou genéricas viram hashtags ruins (#so, #dia); só entram termos com 5+ letras.
    const strong = words => words.filter(word => word.length >= 5);
    const candidates = [...strong(tagWords(niche)), ...strong(tagWords(title))];
    for (const word of candidates.filter(word => word && word.length <= 40)) {
      hashtags.add('#' + word);
      if (hashtags.size === 5) break;
    }
    for (const word of TAG_DEFAULTS[language?.slice(0, 2)] || TAG_DEFAULTS.pt) {
      if (hashtags.size >= 3) break;
      hashtags.add('#' + word);
    }
  }
  return [short, [...hashtags].join(' ')].filter(Boolean).join('\n\n');
}
export function validId(value) {
  if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(value))throw new Error('Identificador inválido.');
  return value;
}
export function pngBytes(input) {
  const bytes=Buffer.from(input);
  if(bytes.length>30*1024*1024||bytes.length<45||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error('A imagem não é um PNG válido.');
  let pos=8,header=false,end=false; const idat=[];
  while(pos+12<=bytes.length){
    const n=bytes.readUInt32BE(pos),type=bytes.toString('ascii',pos+4,pos+8);
    if(pos+n+12>bytes.length)throw new Error('PNG incompleto.');
    if(type==='IHDR'){if(n!==13||header||pos!==8)throw new Error('PNG inválido.');header=true;const w=bytes.readUInt32BE(pos+8),h=bytes.readUInt32BE(pos+12);if(!w||!h||w*h>40000000)throw new Error('Dimensões PNG inválidas.');}
    if(type==='IDAT')idat.push(bytes.subarray(pos+8,pos+8+n));
    pos+=n+12;if(type==='IEND'){end=true;break;}
  }
  if(!header||!end||!idat.length||pos!==bytes.length)throw new Error('PNG inválido ou incompleto.');
  try{if(!unzlibSync(Buffer.concat(idat)).length)throw Error();}catch{throw new Error('Pixels PNG inválidos.');}
  return bytes;
}
export function validateReference(reference) {
  if(!reference||typeof reference!=='object')throw new Error('Referência de imagem inválida.');
  const name=text(reference.name,200),dataUrl=text(reference.dataUrl,42*1024*1024);
  if(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(dataUrl))throw new Error('Referência deve ser uma imagem PNG, JPEG ou WebP.');
  const bytes=Buffer.from(dataUrl.split(',')[1],'base64');
  const kind=dataUrl.slice(11,dataUrl.indexOf(';'));
  if(kind==='png')pngBytes(bytes);
  else if(kind==='jpeg'&&!(bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217))throw new Error('Imagem JPEG inválida.');
  else if(kind==='webp'&&!(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'))throw new Error('Imagem WebP inválida.');
  return {name,dataUrl};
}
const fields=['brand','product','audience','problem','promise','offer','cta','proof','tone','colors','style','freebie','differentiators','territories','designPreset'];
// Documentos aprovados nas entrevistas do curso (Aula 02 e Aula 05).
const documents=['brandContext','designKit'];
export const INTERVIEWS=['brand','design'];
export const CHARACTER_LIMIT=4;
const emptyInterview=()=>({messages:[],document:'',brandName:''});
// Campos de texto do card. Mudar o que aparece na arte deixa a imagem desatualizada.
const slideText=['role','title','body','emphasis','visual','prompt','photo','layout','asset'];
const artText=['title','body','emphasis','visual','prompt','photo','layout','asset'];
// Retrato do texto que vai na arte: diz se uma imagem foi feita com o texto atual do card.
const artKey=s=>JSON.stringify(artText.map(k=>s?.[k]??''));
const IMAGE_FILE=/^[a-f0-9-]{36}\.png$/;
const projectText={title:200,brief:30000,caption:30000,architectureId:100,goal:200,editorialLine:2000,visualConcept:4000};
function style(value){const v=String(value||'ia');if(!STYLES.includes(v))throw new Error('Estilo inválido.');return v;}
function format(value){const v=String(value||'carrossel');if(!FORMATS.includes(v))throw new Error('Formato inválido.');return v;}
function variant(value){const n=Number(value||0);if(!Number.isInteger(n)||n<0||n>2)throw new Error('Variante inválida.');return n;}
// Perfil e fotos da marca: foto de perfil, fotos com o rosto, cenas aprovadas para fotos simples
// e imagens da marca (logo e produtos) que podem aparecer nos cards.
const emptyMedia=()=>({displayName:'',handle:'',verified:true,avatar:'',avatarPersonaId:null,faces:[],scenes:[],assets:[],logoOnCards:true});
export const ASSET_KINDS=['logo','produto','outro'];
function assetKind(value){const v=String(value||'outro');if(!ASSET_KINDS.includes(v))throw new Error('Tipo de imagem inválido.');return v;}
// Imagens anexadas ao criar o carrossel: referência ou algo que deve aparecer num card.
// referenceId marca o post escolhido na Biblioteca ("Usar referência"): ele é o modelo da arte, não um anexo comum.
export function validateAttachments(list){if(!Array.isArray(list)||list.length>6)throw new Error('Anexe até seis imagens.');return list.map(a=>({id:a.id?validId(a.id):randomUUID(),...validateReference(a),...(typeof a.referenceId==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(a.referenceId)?{referenceId:a.referenceId}:{})}));}
// Projetos salvos antes da correção perderam o referenceId; o nome que a Biblioteca dá ao anexo ainda o identifica.
export function isLibraryReference(a){return Boolean(a?.referenceId)||/^Referência \S+ · .+\.webp$/.test(String(a?.name||''));}
const SCENE_STATUS=['pending','approved','rejected'];
function imageUrl(value){if(!value)return '';return validateReference({name:'imagem',dataUrl:value}).dataUrl;}
export const CARD_COUNTS=Array.from({length:11},(_,index)=>index);
function cardCount(value){const n=Number(value||0);if(!Number.isInteger(n)||!CARD_COUNTS.includes(n))throw new Error('Quantidade de cards inválida.');return n;}
const defaultSettings=()=>({weeklyGoal:5,driveFolder:'',firstCompletedAt:'',lastReminderAt:'',language:'pt-BR'});
// Feedback da pessoa para a ferramenta: entra em todas as gerações seguintes da área marcada.
export const FEEDBACK_AREAS=['texto','visual','geral'];
// Contas do Instagram padrão deste perfil (a chave e a lista de contas do Composio ficam fora da biblioteca).
const emptyInstagram=()=>({defaults:[]});
export class Store {
  // language: idioma da tela só para uma biblioteca nova (sem state.json nem cópia); quem já tem biblioteca não muda.
  constructor(root,{language}={}){this.root=resolve(root);this.blobs=new Map();this.initialLanguage=language==='es'?'es':null;this.data={profile:null,personas:[],activePersonaId:null,characters:[],projects:[],ideas:[],media:emptyMedia(),feedback:[],instagram:emptyInstagram(),settings:defaultSettings(),onboarding:{brand:emptyInterview(),design:emptyInterview()}};this.queue=Promise.resolve();}
  async init(){
    await mkdir(join(this.root,'images'),{recursive:true});await mkdir(join(this.root,BLOB_DIR),{recursive:true});
    const file=join(this.root,'state.json');
    try{
      const raw=await readOptional(file);
      if(!raw){
        const backup=await readOptional(join(this.root,STATE_BACKUP));
        if(backup)this.data=parseState(backup);
        else if(this.initialLanguage)this.data.settings.language=this.initialLanguage;
      }else{
        try{this.data=parseState(raw);}
        catch{
          this.data=parseState(await readFile(join(this.root,STATE_BACKUP)));
          await copyFile(file,join(this.root,`state-damaged-${randomUUID()}.json`));
        }
      }
    }catch(cause){throw new Error('A biblioteca local não pôde ser lida. Seus arquivos foram preservados.',{cause});}
    await this.loadBlobs();
    if(!Array.isArray(this.data.personas))this.data.personas=[];
    if(!Array.isArray(this.data.characters))this.data.characters=[];
    for(const persona of this.data.personas)if(!persona.keepBlock)persona.keepBlock=keepBlock(persona);
    if(!this.data.personas.some(p=>p.id===this.data.activePersonaId))this.data.activePersonaId=null;
    this.data.onboarding={brand:emptyInterview(),design:emptyInterview(),...this.data.onboarding};
    if(!Array.isArray(this.data.ideas))this.data.ideas=[];
    if(!Array.isArray(this.data.feedback))this.data.feedback=[];
    this.data.settings={...defaultSettings(),...this.data.settings};
    this.data.analytics={reports:{},snapshots:{},sources:[],...this.data.analytics};
    this.data.media={...emptyMedia(),...this.data.media};
    if(this.data.media.avatarPersonaId){
      const persona=this.data.personas.find(p=>p.id===this.data.media.avatarPersonaId && p.anchor);
      this.data.media.avatarPersonaId=persona?.id??null;
      this.data.media.avatar=persona?.anchor??'';
    }
    this.data.instagram={defaults:Array.isArray(this.data.instagram?.defaults)?this.data.instagram.defaults:this.data.instagram?.connectedAccountId?[this.data.instagram.connectedAccountId]:[]};
    // Cada cena guarda uma série de fotos do mesmo ambiente; a primeira é a capa da série.
    for(const sc of this.data.media.scenes){if(!Array.isArray(sc.images))sc.images=sc.image?[sc.image]:[];}
    if(!Array.isArray(this.data.media.assets))this.data.media.assets=[];
    // Projetos anteriores ao fluxo texto → capa → restante: arte existente vale como texto aprovado.
    for(const p of this.data.projects){if(p.textApproved===undefined)p.textApproved=p.slides.some(s=>s.image);if(!Array.isArray(p.coverOptions))p.coverOptions=[];if(!p.format)p.format='carrossel';if(!p.style)p.style='ia';if(p.styleVariant===undefined)p.styleVariant=0;if(p.sourceId===undefined)p.sourceId='';if(!Array.isArray(p.attachments))p.attachments=[];}
    for(const p of this.data.projects)if(['planning','generating'].includes(p.status)){p.status='draft';p.slides=p.slides.map(s=>s.state==='generating'?{...s,state:s.previousState||(s.image?'complete':'draft')}:s);p.error='A operação foi interrompida. Você pode continuar deste rascunho.';}
    await this.persist();
    // Só limpe órfãos se as duas cópias do índice já apontarem para os blobs atuais.
    if(this.backupCurrent){
      const retained=new Set(this.blobs.values());
      for(const file of await readdir(join(this.root,BLOB_DIR)).catch(()=>[]))
        if(/^[a-f0-9]{40}\.(?:png|jpg|webp)$/.test(file)&&!retained.has(file))await unlink(join(this.root,BLOB_DIR,file)).catch(()=>{});
    }
    return this;
  }
  state(){return structuredClone(this.data);}
  analytics(){return structuredClone(this.data.analytics||{reports:{},snapshots:{},sources:[]});}
  async saveAnalytics(report){
    const data=this.analytics(),key=`${report.accountId}:${report.days}`;
    data.reports[key]=structuredClone(report);
    const date=report.updatedAt.slice(0,10),cutoff=Date.parse(report.updatedAt)-90*86400000;
    const history=(data.snapshots[report.accountId]||[]).filter(p=>(report.followers===null||p.date!==date)&&Date.parse(p.date)>=cutoff);
    if(report.followers!==null)history.push({date,followers:report.followers});
    data.snapshots[report.accountId]=history.sort((a,b)=>a.date.localeCompare(b.date));
    this.data.analytics=data;await this.persist();return this.analytics();
  }
  async saveInstagramSource(source){
    const data=this.analytics(),existing=data.sources.find(s=>s.accountId===source.accountId&&s.id===source.id);
    if(existing)Object.assign(existing,structuredClone(source));else data.sources.unshift(structuredClone(source));
    data.sources=data.sources.slice(0,100);
    this.data.analytics=data;await this.persist();return structuredClone(existing||source);
  }
  get(id){validId(id);const p=this.data.projects.find(p=>p.id===id);if(!p)throw new Error('Projeto não encontrado.');return structuredClone(p);}
  // Uma versão da arte que já foi salva em images/ também pode recuperar um blob ausente.
  async loadBlobs(){
    const loaded=new Map();
    const versionFiles=new Map();
    for(const p of this.data.projects){
      for(const art of [...p.slides,...(p.coverOptions||[]),...(p.stories||[])]){
        const key=BLOB_REF.exec(art.image)?.[1],file=art.file||art.versions?.at(-1)?.file;
        if(key&&/^[a-f0-9-]{36}\.png$/.test(file))versionFiles.set(key,file);
      }
    }
    const refs=[];mapStrings(this.data,value=>{const m=BLOB_REF.exec(value);if(m)refs.push(m[1]);return value;});
    for(const name of new Set(refs)){
      const mime=BLOB_MIME[name.split('.').pop()];
      const bytes=await readOptional(join(this.root,BLOB_DIR,name));
      const url=bytes?.length?`data:${mime};base64,${bytes.toString('base64')}`:'';
      if(url&&digest(url)===name.split('.')[0]){loaded.set(name,url);this.blobs.set(url,name);continue;}
      const fallback=versionFiles.get(name);
      const saved=fallback?await readOptional(join(this.root,'images',fallback)):null;
      const recovered=saved?.length?`data:${mime};base64,${saved.toString('base64')}`:'';
      loaded.set(name,recovered&&digest(recovered)===name.split('.')[0]?recovered:'');
    }
    // Uma imagem que sumiu do disco vira campo vazio: o projeto abre e a arte pode ser gerada de novo.
    mapStrings(this.data,value=>{const m=BLOB_REF.exec(value);return m?loaded.get(m[1]):value;});
  }
  persist(){
    // Cada imagem vira referência; só as novas são gravadas em blobs/, antes do state.json que as cita.
    const next=new Map();
    const body=JSON.stringify(this.data,(key,value)=>{
      if(typeof value!=='string'||(value.length<1024&&!['anchor','photo','asset','productAsset'].includes(key)))return value;
      let name=this.blobs.get(value)||next.get(value);
      if(!name){const m=DATA_IMAGE.exec(value);if(!m)return value;name=`${digest(value)}.${m[1]==='jpeg'?'jpg':m[1]}`;}
      next.set(value,name);return `carrossell-imagem://${name}`;
    },2);
    const job=this.queue.then(async()=>{
      for(const [url,name] of next)if(!this.blobs.has(url))
        await writeAtomic(join(this.root,BLOB_DIR,name),Buffer.from(url.slice(url.indexOf(',')+1),'base64'));
      await writeAtomic(join(this.root,'state.json'),body);
      this.blobs=next;
      this.backupCurrent=await writeAtomic(join(this.root,STATE_BACKUP),body).then(()=>true,()=>false);
    });
    this.queue=job.catch(()=>{});return job;
  }
  personas(){return {personas:structuredClone(this.data.personas),activePersonaId:this.data.activePersonaId,avatarPersonaId:this.data.media.avatarPersonaId};}
  dismissedPersonaWarnings(){return new Set(this.data.dismissedPersonaWarnings||[]);}
  async dismissPersonaWarning(pair){
    const dismissed=this.dismissedPersonaWarnings();
    dismissed.add(pair);
    this.data.dismissedPersonaWarnings=[...dismissed];
    await this.persist();
  }
  personaSignatures(){
    return this.data.personas.map(({id,nome,idade,genero,etnia,cabelo,estilo,cenario,anchor,anchorHash})=>({
      id,nome,idade,genero,etnia,cabelo,estilo,cenario,anchor:Boolean(anchor),anchorHash
    }));
  }
  persona(selector){return structuredClone(findPersona(this.data.personas,selector));}
  async savePersona(input,{use=false,nativeHash}={}){
    const initial=input?.id?findPersona(this.data.personas,input.id):null;
    const fields=validatePersona({...initial,...input});
    const photo=initial?.anchor||input?.anchor;
    const newHash=photo&&!initial?.anchorHash?await photoHash(photo,input.anchorHash,nativeHash):'';
    // A decodificação pode terminar após outra edição do mesmo avatar.
    const old=initial?findPersona(this.data.personas,initial.id):null;
    const anchor=input?.anchor??old?.anchor??'';
    if(old?.anchor && anchor!==old.anchor)throw new Error('A foto-âncora original deste avatar já está salva. Crie outro avatar para usar uma nova foto.');
    const anchorHash=anchor?(old?.anchorHash||newHash):'';
    const now=new Date().toISOString();
    const savedFields=old===initial?fields:validatePersona({...old,...input});
    const persona={...savedFields,id:old?.id||randomUUID(),anchor,anchorHash,keepBlock:keepBlock(savedFields),createdAt:old?.createdAt||now,updatedAt:now};
    this.data.personas=old?this.data.personas.map(p=>p.id===old.id?persona:p):[...this.data.personas,persona];
    if(use)this.data.activePersonaId=persona.id;
    await this.persist();return structuredClone(persona);
  }
  async usePersona(selector){
    this.data.activePersonaId=this.persona(selector).id;
    await this.persist();
  }
  async setProfileAvatar(selector){
    const {id,anchor}=this.persona(selector);
    if(!anchor)throw new Error('Salve a foto-âncora antes de usar o avatar como cara do perfil.');
    this.data.media={...this.data.media,avatar:anchor,avatarPersonaId:id};
    this.data.activePersonaId=id;
    await this.persist();
  }
  async deletePersona(selector){
    const {id}=this.persona(selector);
    this.data.personas=this.data.personas.filter(p=>p.id!==id);
    this.data.characters=this.data.characters.filter(c=>c.personaId!==id);
    if(this.data.activePersonaId===id)this.data.activePersonaId=null;
    if(this.data.media.avatarPersonaId===id)this.data.media={...this.data.media,avatar:'',avatarPersonaId:null};
    await this.persist();
  }
  // Personagens fixos da marca: mascote ou desenho com imagem própria, ou um avatar UGC já salvo (usa a foto-âncora dele).
  characters(){return structuredClone(this.data.characters);}
  async saveCharacter(input){
    if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Personagem inválido.');
    const old=input.id?this.data.characters.find(c=>c.id===validId(input.id)):null;
    if(input.id&&!old)throw new Error('Personagem não encontrado.');
    if(!old&&this.data.characters.length>=CHARACTER_LIMIT)throw new Error('Use até 4 personagens por marca.');
    const personaId=input.personaId!==undefined?String(input.personaId||''):old?.personaId||'';
    const persona=personaId?findPersona(this.data.personas,personaId):null;
    if(persona&&!persona.anchor)throw new Error('Gere ou envie a foto-âncora do avatar antes de usá-lo como personagem.');
    if(persona&&this.data.characters.some(c=>c.personaId===persona.id&&c.id!==old?.id))throw new Error('Este avatar já é um personagem da marca.');
    const nome=text(String(input.nome??old?.nome??persona?.nome??''),60).trim();
    if(!nome)throw new Error('Dê um nome ao personagem.');
    const descricao=text(String(input.descricao??old?.descricao??''),600).trim();
    let image=persona?'':(input.image!==undefined?String(input.image||''):old?.image||'');
    if(image)image=validateReference({name:nome,dataUrl:image}).dataUrl;
    if(!persona&&!descricao&&!image)throw new Error('Descreva o personagem ou envie uma imagem dele.');
    const now=new Date().toISOString();
    const character={id:old?.id||randomUUID(),nome,descricao,image,personaId:persona?.id||'',ativo:input.ativo!==undefined?input.ativo!==false:old?.ativo??true,createdAt:old?.createdAt||now,updatedAt:now};
    this.data.characters=old?this.data.characters.map(c=>c.id===old.id?character:c):[...this.data.characters,character];
    await this.persist();return structuredClone(character);
  }
  async deleteCharacter(id){
    const key=validId(id);if(!this.data.characters.some(c=>c.id===key))throw new Error('Personagem não encontrado.');
    this.data.characters=this.data.characters.filter(c=>c.id!==key);await this.persist();
  }
  // Elenco que entra nas gerações: só os ativos, com a imagem resolvida (avatar UGC usa a foto-âncora atual).
  castForArt(){
    return this.data.characters.filter(c=>c.ativo!==false).map(c=>{
      const persona=c.personaId?this.data.personas.find(p=>p.id===c.personaId):null;
      if(c.personaId&&!persona?.anchor)return null;
      const look=persona?[persona.idade&&`${persona.idade} anos`,persona.genero,persona.etnia,persona.cabelo,persona.olhos,persona.marcaFixa,persona.porte,persona.estilo&&`roupa ${persona.estilo}`].filter(Boolean).join(', '):'';
      return {id:c.id,nome:c.nome,descricao:[c.descricao,look].filter(Boolean).join('. '),image:persona?.anchor||c.image||'',avatar:Boolean(persona)};
    }).filter(Boolean);
  }
  async saveProfile(profile){
    if(!profile||typeof profile!=='object'||Array.isArray(profile))throw new Error('Perfil inválido.');
    const result={};for(const key of Object.keys(profile))if(![...fields,...documents,'references'].includes(key))throw new Error('Campo do perfil não permitido.');
    for(const key of fields)result[key]=text(profile[key]??'',10000);
    for(const key of documents)result[key]=text(profile[key]??'',40000);
    if(profile.references!==undefined&&!Array.isArray(profile.references))throw new Error('Referências inválidas.');
    if((profile.references?.length||0)>6)throw new Error('Use até seis referências.');
    result.references=(profile.references||[]).map(validateReference);this.data.profile=result;await this.persist();return this.state();
  }
  interview(kind){if(!INTERVIEWS.includes(kind))throw new Error('Entrevista inválida.');return structuredClone(this.data.onboarding[kind]);}
  async saveInterview(kind,patch){
    const current=this.interview(kind),next={...current};
    if(patch.messages!==undefined){if(!Array.isArray(patch.messages)||patch.messages.length>80)throw new Error('Conversa inválida.');next.messages=patch.messages.map(m=>({id:validId(m.id),role:m.role==='user'?'user':'assistant',text:text(m.text,20000)}));}
    if(patch.document!==undefined)next.document=text(patch.document,40000);
    if(patch.brandName!==undefined)next.brandName=text(patch.brandName,200);
    this.data.onboarding[kind]=next;await this.persist();return this.interview(kind);
  }
  async resetInterview(kind){this.interview(kind);this.data.onboarding[kind]=emptyInterview();await this.persist();return this.interview(kind);}
  async saveSettings(patch){
    if(!patch||typeof patch!=='object'||Array.isArray(patch))throw new Error('Configurações inválidas.');
    const next={...this.data.settings};
    for(const key of Object.keys(patch)){
      if(key==='weeklyGoal'){const n=Number(patch[key]);if(!Number.isInteger(n)||n<1||n>50)throw new Error('Meta semanal inválida.');next.weeklyGoal=n;}
      else if(key==='provider'){if(!['chatgpt','cli'].includes(patch[key]))throw new Error('Provedor de geração inválido.');next.provider=patch[key];}
      else if(key==='driveFolder')next.driveFolder=text(patch[key],1000);
      else if(key==='firstCompletedAt'||key==='lastReminderAt')next[key]=text(patch[key],40);
      else if(key==='language'){if(patch[key]!=='pt-BR'&&patch[key]!=='es')throw new Error('Idioma inválido.');next.language=patch[key];}
      // Idioma padrão dos carrosséis deste perfil (rotina, Telegram e o próximo carrossel criado).
      // Estilo de ilustração e tipografia fixados pelo usuário para a Arte com IA (vazio = automático).
      else if(key==='artDirection')next.artDirection=validArtDirection(patch[key])||{};
      else if(key==='contentLanguage'){if(!CONTENT_LANGUAGES.includes(patch[key]))throw new Error('Idioma do carrossel inválido.');next.contentLanguage=patch[key];}
      else throw new Error('Configuração não permitida.');
    }
    this.data.settings=next;await this.persist();return this.state();
  }
  async createProject({title,brief,architectureId='',goal='',editorialLine='',visualConcept='',cardCount:cards=0,format:kind='carrossel',style:look='ia',sourceId='',attachments=[],madeBy='',language='',persona='',productAsset='',ugcOfflineAnchor=false}, {reservedId}={}){
    if(language&&!CONTENT_LANGUAGES.includes(language))throw new Error('Idioma do carrossel inválido.');
    // Sem escolha, vale o padrão do perfil; sem padrão, o idioma da tela (como antes).
    const contentLanguage=normalizeContentLanguage(language||this.data.settings.contentLanguage,this.data.settings.language);
    const id=reservedId?validId(reservedId):randomUUID();
    if(this.data.projects.some(p=>p.id===id))return this.get(id);
    const now=new Date().toISOString();const f=format(kind);const p={id,language:contentLanguage,format:f,style:f==='carrossel'?style(look):'ia',styleVariant:0,sourceId:sourceId?validId(sourceId):'',attachments:validateAttachments(attachments),title:text(title,200).trim()||(normalizeLocale(this.data.settings.language)==='es'?'Nuevo carrusel':'Novo carrossel'),brief:text(brief),architectureId:text(architectureId,100),goal:text(goal,200),cardCount:cardCount(cards),publishedAt:'',madeBy:text(String(madeBy||''),40),stories:[],editorialLine:text(editorialLine,2000),visualConcept:text(visualConcept,4000),textApproved:false,coverOptions:[],ctaKit:null,results:null,status:'draft',slides:[],caption:'',architecture:'',messages:[],createdAt:now,updatedAt:now};
    if(p.style==='ugc'){
      p.persona=persona?this.persona(persona).id:'';
      if(productAsset)unpackPhoto(productAsset);
      p.productAsset=productAsset;
      p.ugcOfflineAnchor=ugcOfflineAnchor===true;
    }
    this.data.projects.unshift(p);
    try{await this.persist();}
    catch(error){
      this.data.projects=this.data.projects.filter(project=>project.id!==id);
      await this.persist().catch(()=>{});
      throw error;
    }
    return this.get(id);
  }
  async saveProject(args){
    if(!args||typeof args!=='object')throw new Error('Projeto inválido.');
    for(const key of Object.keys(args))if(!['id','slides','cardCount','style','attachments',...Object.keys(projectText)].includes(key))throw new Error('Campo do projeto não permitido.');
    const patch={};for(const [key,max] of Object.entries(projectText))if(args[key]!==undefined)patch[key]=text(args[key],max);
    if(args.cardCount!==undefined)patch.cardCount=cardCount(args.cardCount);
    if(args.attachments!==undefined)patch.attachments=validateAttachments(args.attachments);
    // Trocar o estilo guarda as artes do estilo atual em looks; ao voltar para ele, elas voltam.
    // Card cujo texto mudou nesse meio-tempo volta marcado para atualizar.
    if(args.style!==undefined){const current=this.get(args.id);const next=style(args.style);if(current.format!=='carrossel'&&next!=='ia')throw new Error('Estilo só se aplica a carrosséis.');if(next!==current.style){
      const looks={...(current.looks||{})};
      const kept=current.slides.filter(s=>s.image&&IMAGE_FILE.test(s.versions?.at(-1)?.file||'')).map(s=>({id:s.id,file:s.versions.at(-1).file,state:s.state==='generating'?(s.previousState||'complete'):(s.state||'complete'),text:artKey(s)}));
      if(kept.length)looks[current.style]={styleVariant:current.styleVariant||0,slides:kept};else delete looks[current.style];
      const back=looks[next];delete looks[next];
      const restored=new Map();
      for(const saved of back?.slides||[]){if(!IMAGE_FILE.test(saved.file))continue;const bytes=await readOptional(join(this.root,'images',saved.file));if(bytes?.length)restored.set(saved.id,{...saved,image:`data:image/png;base64,${bytes.toString('base64')}`});}
      patch.looks=looks;patch.style=next;patch.styleVariant=restored.size?back.styleVariant||0:0;patch.coverOptions=[];
      patch.slides=current.slides.map(({image,state,previousState,...s})=>{const r=restored.get(s.id);if(!r)return s;return {...s,image:r.image,state:r.state==='complete'&&r.text===artKey(s)?'complete':'outdated',versions:[...(s.versions||[]),{file:r.file,createdAt:new Date().toISOString()}]};});
      patch.status=!current.slides.length?'draft':patch.slides.every(s=>s.image&&s.state==='complete')?'complete':'ready';
    }}
    if(args.slides!==undefined){patch.slides=this.validateSlides(args.slides,patch.slides||this.get(args.id).slides,patch.style||this.get(args.id).style);if(patch.slides.some(s=>s.state==='outdated'))patch.status='ready';}
    return this.update(args.id,patch);
  }
  validateSlides(slides,previous=[],look=''){
    if(!Array.isArray(slides)||slides.length>20)throw new Error('Slides inválidos: use até vinte slides.');
    const seen=new Set();return slides.map((s,i)=>{
      const id=validId(s.id||randomUUID());if(seen.has(id))throw new Error('Slide repetido.');seen.add(id);
      const old=previous.find(p=>p.id===id);const result={id,index:i+1};
      for(const k of slideText){
        let value=s[k]??'';
        if(['photo','asset'].includes(k)&&typeof value==='string'){
          const ref=BLOB_REF.exec(value);
          if(ref){
            const blob=[...this.blobs].find(([,name])=>name===ref[1]);
            if(!blob)throw new Error('O arquivo da foto não está disponível neste perfil.');
            value=blob[0];
          }
          if(value.startsWith('data:')){unpackPhoto(value);result[k]=value;continue;}
        }
        result[k]=text(value,12000);
      }
      if(s.scene!==undefined&&s.scene!==null&&s.scene!=='')result.scene=validateScene(s.scene);
      if(s.product===true)result.product=true;
      if(result.layout&&!LAYOUTS.includes(result.layout))result.layout='text';
      if(old?.image){result.image=old.image;result.versions=old.versions;if(old.legibility)result.legibility=old.legibility;result.state=(artText.some(k=>result[k]!==(old[k]??''))||(look==='ugc'&&(result.role!==old.role||Boolean(result.product)!==Boolean(old.product))))?'outdated':old.state;}
      return result;
    });
  }
  async update(id,patch){this.get(id);const p=this.data.projects.find(p=>p.id===id);Object.assign(p,structuredClone(patch),{updatedAt:new Date().toISOString()});await this.persist();return this.get(id);}
  async duplicate(id){const original=this.get(id),copy={...original,id:randomUUID(),title:`${original.title} (cópia)`,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};copy.status=copy.slides.length&&copy.slides.every(s=>s.image)?'complete':copy.slides.length?'ready':'draft';delete copy.error;this.data.projects.unshift(copy);await this.persist();return this.get(copy.id);}
  async delete(id){this.get(id);this.data.projects=this.data.projects.filter(p=>p.id!==id);await this.persist();return this.state();}
  // Opções de capa ficam no projeto até a pessoa escolher uma (fluxo: texto aprovado → capa → restante).
  async addCoverOption(id,input,meta={}){
    const bytes=pngBytes(input),p=this.get(id);const file=`${randomUUID()}.png`;await writeFile(join(this.root,'images',file),bytes);
    const option={id:randomUUID(),file,image:`data:image/png;base64,${bytes.toString('base64')}`,text:artKey(p.slides[0]),createdAt:new Date().toISOString(),...(meta.variant!==undefined?{variant:variant(meta.variant)}:{})};
    return this.update(id,{coverOptions:[...(meta.replace?[]:(p.coverOptions||[])),option].slice(-6)});
  }
  async chooseCover(id,optionId){
    const p=this.get(id),option=(p.coverOptions||[]).find(o=>o.id===validId(optionId));if(!option)throw new Error('Opção de capa não encontrada.');
    if(!p.slides.length)throw new Error('Crie o texto antes de escolher a capa.');
    if(option.variant!==undefined)await this.update(id,{styleVariant:option.variant});
    let chosen=await this.addImage(id,p.slides[0].id,Buffer.from(option.image.split(',')[1],'base64'));
    if(option.legibility)chosen=await this.update(id,{slides:chosen.slides.map((s,i)=>i===0?{...s,legibility:option.legibility}:s)});
    // Opção feita antes de a pessoa editar o texto da capa: a capa entra, mas fica para atualizar com o texto novo.
    if(option.text===undefined||option.text===artKey(chosen.slides[0]))return chosen;
    return this.update(id,{slides:chosen.slides.map((s,i)=>i===0?{...s,state:'outdated'}:s),status:'ready'});
  }
  media(){return structuredClone(this.data.media);}
  // Atualiza o perfil e as fotos da marca por partes, sem reenviar tudo.
  async saveMedia(patch){
    if(!patch||typeof patch!=='object'||Array.isArray(patch))throw new Error('Dados da marca inválidos.');
    const next=this.media();
    for(const key of Object.keys(patch)){
      const value=patch[key];
      if(key==='displayName')next.displayName=text(value,80);
      else if(key==='handle')next.handle=text(value,60).replace(/^@+/,'').replace(/\s+/g,'');
      else if(key==='verified')next.verified=Boolean(value);
      else if(key==='logoOnCards')next.logoOnCards=Boolean(value);
      else if(key==='avatar'){next.avatar=imageUrl(value);next.avatarPersonaId=null;}
      else if(key==='addFaces'){if(!Array.isArray(value))throw new Error('Fotos inválidas.');for(const f of value)next.faces.push({id:randomUUID(),name:text(String(f.name||'Foto'),120),dataUrl:validateReference(f).dataUrl,onColor:{}});if(next.faces.length>10)throw new Error('Use até dez fotos com o seu rosto.');}
      else if(key==='removeFace'){validId(value);next.faces=next.faces.filter(f=>f.id!==value);}
      else if(key==='faceOnColor'){const face=next.faces.find(f=>f.id===validId(value?.id));if(!face)throw new Error('Foto não encontrada.');if(!/^#[0-9a-f]{6}$/i.test(String(value.color)))throw new Error('Cor inválida.');face.onColor={...(face.onColor||{}),[value.color.toLowerCase()]:imageUrl(value.dataUrl)};}
      else if(key==='addScenes'){if(!Array.isArray(value)||value.length>12)throw new Error('Cenas inválidas.');for(const sc of value)next.scenes.push({id:randomUUID(),label:text(String(sc.label||''),160),prompt:text(String(sc.prompt||''),2000),status:'pending',image:'',images:[]});next.scenes=next.scenes.slice(-30);}
      else if(key==='scene'){const sc=next.scenes.find(x=>x.id===validId(value?.id));if(!sc)throw new Error('Cena não encontrada.');if(value.status!==undefined){if(!SCENE_STATUS.includes(value.status))throw new Error('Situação inválida.');sc.status=value.status;}if(!Array.isArray(sc.images))sc.images=sc.image?[sc.image]:[];if(value.image!==undefined){sc.image=imageUrl(value.image);sc.images=sc.image?[sc.image,...sc.images.filter(i=>i!==sc.image)].slice(0,10):[];}if(value.addImage!==undefined){const url=imageUrl(value.addImage);if(url){sc.images=[...sc.images,url].slice(-10);sc.image=sc.images[0];}}if(value.removeImage!==undefined){const n=Number(value.removeImage);if(!Number.isInteger(n))throw new Error('Foto inválida.');sc.images=sc.images.filter((_,i)=>i!==n);sc.image=sc.images[0]||'';}}
      else if(key==='removeScene'){validId(value);next.scenes=next.scenes.filter(x=>x.id!==value);}
      else if(key==='addAssets'){if(!Array.isArray(value))throw new Error('Imagens inválidas.');for(const a of value)next.assets.push({id:randomUUID(),...validateReference({name:text(String(a.name||'Imagem'),120),dataUrl:a.dataUrl}),kind:assetKind(a.kind)});if(next.assets.length>12)throw new Error('Use até doze imagens da marca.');}
      else if(key==='asset'){const a=next.assets.find(x=>x.id===validId(value?.id));if(!a)throw new Error('Imagem não encontrada.');if(value.name!==undefined)a.name=text(String(value.name),120);if(value.kind!==undefined)a.kind=assetKind(value.kind);}
      else if(key==='removeAsset'){validId(value);next.assets=next.assets.filter(x=>x.id!==value);}
      else throw new Error('Campo da marca não permitido.');
    }
    this.data.media=next;await this.persist();return this.media();
  }
  instagram(){return structuredClone(this.data.instagram);}
  // Contas do Instagram (ids de conexão do Composio) marcadas como padrão deste perfil ao postar.
  async saveInstagram({defaults}){
    if(!Array.isArray(defaults)||defaults.length>20)throw new Error('Contas do Instagram inválidas.');
    this.data.instagram={defaults:[...new Set(defaults.map(id=>text(String(id),100)))]};await this.persist();return this.instagram();
  }
  feedback(){return structuredClone(this.data.feedback);}
  async addFeedback({text:value,area='geral',projectId=''}){
    const clean=text(String(value??''),600).trim();if(clean.length<3)throw new Error('Escreva o que o Carrossell deve fazer diferente.');
    if(!FEEDBACK_AREAS.includes(area))throw new Error('Área do feedback inválida.');
    const item={id:randomUUID(),text:clean,area,projectId:projectId?validId(projectId):'',createdAt:new Date().toISOString()};
    this.data.feedback=[item,...this.data.feedback].slice(0,40);await this.persist();return this.feedback();
  }
  async removeFeedback(id){validId(id);this.data.feedback=this.data.feedback.filter(f=>f.id!==id);await this.persist();return this.feedback();}
  ideaBatches(){return structuredClone(this.data.ideas);}
  async saveIdeaBatch(batch){this.data.ideas=[batch,...this.data.ideas].slice(0,40);await this.persist();return batch;}
  async deleteIdeaBatch(id){validId(id);this.data.ideas=this.data.ideas.filter(b=>b.id!==id);await this.persist();}
  async addImage(id,slideId,input){
    const bytes=pngBytes(input);validId(slideId);this.get(id);
    const file=`${randomUUID()}.png`;await writeFile(join(this.root,'images',file),bytes);
    const p=this.get(id),slide=p.slides.find(s=>s.id===slideId);
    if(!slide){await unlink(join(this.root,'images',file)).catch(()=>{});throw new Error('Slide não encontrado.');}
    const image=`data:image/png;base64,${bytes.toString('base64')}`;
    slide.versions=[...(slide.versions||[]),{file,createdAt:new Date().toISOString()}];slide.image=image;slide.state='complete';delete slide.legibility;
    return this.update(id,{slides:p.slides});
  }
  // A mesma lista de arquivos serve ao ZIP, ao celular e à pasta do Google Drive.
  exportFiles(id,{tiktok=false}={}){const p=this.get(id);if(!p.slides.length||p.slides.some(s=>!s.image||s.state==='outdated'||s.state==='generating'))throw new Error('Carrossel incompleto. Atualize as imagens de todos os slides antes de exportar.');const files={};
    for(const [i,s]of p.slides.entries()){const bytes=pngBytes(Buffer.from(s.image.split(',')[1],'base64'));files[`${String(i+1).padStart(2,'0')}.png`]=bytes;}
    files['legenda.txt']=strToU8(p.caption||'');
    if (tiktok) {
      const personaId = p.persona || (p.style === 'ugc' ? this.data.activePersonaId : null);
      const persona = this.data.personas.find(({ id }) => id === personaId);
      files['tiktok.txt'] = strToU8(tiktokCaption(p, persona?.nicho));
    }
    if(p.ctaKit){const k=p.ctaKit;files['cta-e-dm.txt']=strToU8([`Palavras-chave: ${k.keywords.join(', ')}`,`CTA do primeiro card: ${k.firstCardCta}`,`CTA do último card: ${k.lastCardCta}`,`Material gratuito: ${k.freebie}`,'',`DM 1:\n${k.dm1}`,'',`DM 2:\n${k.dm2}`].join('\n'));}
    if(p.stories?.length){
      files['stories.txt']=strToU8(p.stories.map((s,i)=>[`STORY ${i+1} — ${s.type}`,s.text,s.sticker?`Sticker: ${s.sticker}`:'',s.cta?`CTA: ${s.cta}`:''].filter(Boolean).join('\n')).join('\n\n'));
      p.stories.forEach((s,i)=>{if(s.image)files[`stories/${String(i+1).padStart(2,'0')}.png`]=pngBytes(Buffer.from(s.image.split(',')[1],'base64'));});
    }
    return files;
  }
  async exportZip(id,options){return zipSync(this.exportFiles(id,options),{level:0});}
  async saveStories(id,stories){
    if(!Array.isArray(stories)||!stories.length||stories.length>10)throw new Error('Sequência de stories inválida.');
    const clean=stories.map(s=>({id:validId(s.id||randomUUID()),type:text(String(s.type||'Story'),60),text:text(String(s.text||'').split('\n').map(l=>l.trim()).join('\n').trim(),2000),sticker:text(String(s.sticker||''),500),cta:text(String(s.cta||''),500),visual:text(String(s.visual||''),2000)}));
    return this.update(id,{stories:clean});
  }
  // art: "simples" (texto em fundo liso, montado pelo app) ou "ia" (arte gerada com o Design Kit).
  async addStoryImage(id,storyId,input,{art='ia'}={}){
    const bytes=pngBytes(input),p=this.get(id),story=(p.stories||[]).find(s=>s.id===validId(storyId));if(!story)throw new Error('Story não encontrado.');
    const file=`${randomUUID()}.png`;await writeFile(join(this.root,'images',file),bytes);
    story.image=`data:image/png;base64,${bytes.toString('base64')}`;story.file=file;story.art=art==='simples'?'simples':'ia';
    return this.update(id,{stories:p.stories});
  }
  // Edição do texto de um story pela pessoa; a arte simples é refeita em seguida pelo runtime.
  async saveStory(id,storyId,{text:value,sticker,cta}={}){
    const p=this.get(id),story=(p.stories||[]).find(s=>s.id===validId(storyId));if(!story)throw new Error('Story não encontrado.');
    if(value!==undefined)story.text=text(String(value),2000);
    if(sticker!==undefined)story.sticker=text(String(sticker),500);
    if(cta!==undefined)story.cta=text(String(cta),500);
    return this.update(id,{stories:p.stories});
  }
}
