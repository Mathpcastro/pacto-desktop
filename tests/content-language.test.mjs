import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../core/store.mjs';
import { Runtime } from '../core/runtime.mjs';
import { loadKnowledge } from '../core/knowledge.mjs';
import { localizePrompt, normalizeContentLanguage, templateCopy } from '../core/i18n.mjs';
import { threadInstructions } from '../core/codex.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH7sAAAAASUVORK5CYII=','base64');
const render={fonts:{},png:async()=>png,pdf:async()=>Buffer.from('%PDF-1.7')};
async function fixture(t,run){
  const root=await mkdtemp(join(tmpdir(),'carrossell-language-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const store=await new Store(root).init(),calls=[];
  const runtime=new Runtime({store,knowledge:loadKnowledge(),dialogs:{render},codex:{status:{account:{connected:true}},cancel:async()=>{},run:async args=>{calls.push(args);return run?run(args):{text:'{}',images:[]};}}});
  return {store,runtime,calls};
}

test('each carousel language rewrites the Portuguese language orders and adds its own output contract',()=>{
  const prompt='Crie o texto. Responda em português do Brasil e retorne JSON conforme o esquema. CTA como "Arrasta para o lado".';
  assert.equal(localizePrompt(prompt,'pt-BR'),prompt);
  const en=localizePrompt(prompt,'en');assert.match(en,/Answer in American English and return JSON matching the schema\./);assert.match(en,/OUTPUT LANGUAGE \(mandatory/);assert.match(en,/como "Swipe"/);
  const pt=localizePrompt(prompt,'pt-PT');assert.match(pt,/Responde em português de Portugal e devolve JSON/);assert.match(pt,/IDIOMA DE SAÍDA/);assert.match(pt,/estou a fazer/);assert.match(pt,/como "Desliza para o lado"/);
  const es=localizePrompt(prompt,'es');assert.match(es,/IDIOMA DE SALIDA/);
  assert.equal(localizePrompt(en,'en').split('OUTPUT LANGUAGE').length,2,'o contrato não se repete');
  assert.equal(templateCopy('en').swipe,'swipe ›');assert.equal(templateCopy('pt-PT').brand,'A tua marca');assert.equal(templateCopy('pt-BR').swipe,'arrasta pro lado ›');
  assert.equal(normalizeContentLanguage('desconhecido','es'),'es');assert.equal(normalizeContentLanguage('EN-us'),'en');
  assert.match(threadInstructions({locale:'en'}).developerInstructions,/Content and images in American English/);
  assert.match(threadInstructions({locale:'pt-PT'}).developerInstructions,/português de Portugal/);
  assert.match(threadInstructions({locale:'en',textOnly:true}).baseInstructions,/American English/);
});

test('the carousel keeps its own language and the last choice becomes the profile default',async t=>{
  const {store,runtime}=await fixture(t);
  const old=await store.createProject({title:'Antigo',brief:'b'});assert.equal(old.language,'pt-BR');
  const en=await runtime.request('createProject',{title:'English',brief:'b',language:'en'});
  assert.equal(en.language,'en');assert.equal(store.state().settings.contentLanguage,'en');
  const next=await store.createProject({title:'Rotina',brief:'b'});assert.equal(next.language,'en','rotina e Telegram usam o padrão do perfil');
  await assert.rejects(runtime.request('createProject',{title:'x',brief:'b',language:'fr'}),/Idioma do carrossel inválido/);
  await assert.rejects(store.saveSettings({contentLanguage:'fr'}),/Idioma do carrossel inválido/);
  const legacy={...old};delete legacy.language;assert.equal(runtime.contentLanguage(legacy),'pt-BR','projetos antigos seguem o idioma da tela');
  assert.match(runtime.pageMarkup({...en,format:'material',slides:[{id:'a',layout:'cover',title:'T',body:'',emphasis:''}]}),/lang="en"/);
});

test('content requests use the carousel language while app-level requests keep the screen language',async t=>{
  const plan={title:'Checklist',caption:'c',reply:'r',pages:[{id:'p1',layout:'cover',role:'Capa',title:'Checklist',body:'b',emphasis:''},{id:'p2',layout:'text',role:'Texto',title:'Passo',body:'b',emphasis:''}]};
  const {store,runtime,calls}=await fixture(t,()=>({text:JSON.stringify(plan),images:[]}));
  const carousel=await runtime.request('createProject',{title:'Carousel',brief:'b',language:'pt-PT'});
  const material=await runtime.request('createProject',{title:'Material',brief:'Checklist',format:'material',sourceId:carousel.id});
  assert.equal(material.language,'pt-PT','o material herda o idioma do carrossel');
  await runtime.request('generatePlan',{id:material.id});for(let i=0;i<200&&runtime.job;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(calls[0].locale,'pt-PT');assert.match(calls[0].prompt,/IDIOMA DE SAÍDA/);
  await runtime.model({prompt:'Documento da marca. Responda em português do Brasil.'});
  assert.equal(calls.at(-1).locale,'pt-BR');assert.doesNotMatch(calls.at(-1).prompt,/IDIOMA DE SAÍDA|OUTPUT LANGUAGE/);
  assert.equal(store.state().settings.contentLanguage,'pt-PT');
});

test('a new install on a Spanish system opens in Spanish; existing libraries and Portuguese systems do not change',async t=>{
  const { Profiles } = await import('../core/profiles.mjs');
  const { writeFile, unlink } = await import('node:fs/promises');
  const dir=async()=>{const root=await mkdtemp(join(tmpdir(),'carrossell-first-run-'));t.after(()=>rm(root,{recursive:true,force:true}));return root;};
  // Instalação nova, sistema es-MX: tela, carrossel e título padrão em espanhol.
  const fresh=await dir();const es=await new Profiles(fresh,{language:'es'}).init(),esStore=await es.store();
  assert.equal(esStore.state().settings.language,'es');
  const runtime=new Runtime({store:esStore,profiles:es,knowledge:loadKnowledge(),dialogs:{render},codex:{status:{account:{connected:true}},cancel:async()=>{},run:async()=>({text:'{}',images:[]})}});
  assert.equal(runtime.locale(),'es');assert.equal(runtime.defaultContentLanguage(),'es');
  const first=await esStore.createProject({title:'',brief:'b'});assert.equal(first.language,'es');assert.equal(first.title,'Nuevo carrusel');
  // Reabrir continua em espanhol; um perfil novo herda o idioma do perfil ativo.
  assert.equal((await (await new Profiles(fresh).init()).store()).state().settings.language,'es');
  const other=await es.create('Cliente');assert.equal((await es.store(other.id)).state().settings.language,'es');
  // Sem a opção, ou com sistema em português ou outro idioma: tudo como antes.
  for(const language of [undefined,'pt-BR','en','pt-PT']){const s=await (await new Profiles(await dir(),{language}).init()).store();assert.equal(s.state().settings.language,'pt-BR');assert.equal((await s.createProject({title:'',brief:'b'})).language,'pt-BR');}
  const pt=await new Profiles(await dir()).init();assert.equal((await pt.store((await pt.create('Outro')).id)).state().settings.language,'pt-BR');
  // Quem já tem biblioteca não muda, mesmo com o sistema em espanhol (com idioma salvo ou de antes da 1.11).
  const used=await dir();await (await new Store(used).init()).createProject({title:'Antigo',brief:'b'});
  const reopened=await (await new Profiles(used,{language:'es'}).init()).store();
  assert.equal(reopened.state().settings.language,'pt-BR');assert.equal((await reopened.createProject({title:'',brief:'b'})).language,'pt-BR');
  const legacy=await dir();await writeFile(join(legacy,'state.json'),JSON.stringify({profile:null,projects:[],settings:{weeklyGoal:5}}));
  assert.equal((await new Store(legacy,{language:'es'}).init()).state().settings.language,'pt-BR');
  // Biblioteca recuperada só pela cópia de segurança também mantém o idioma dela.
  const restored=await dir();await new Store(restored).init();await unlink(join(restored,'state.json'));
  assert.equal((await new Store(restored,{language:'es'}).init()).state().settings.language,'pt-BR');
});
