import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { _electron } from '@playwright/test';

// Electron real: o card é montado pela memória (carrossell-render://), sem gravar .html no disco, e
// tenta de novo quando a janela não consegue abrir a página (o ERR_FAILED do Windows). Força falhas de
// abertura e confere o PNG, as fontes embutidas e a mensagem final.
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const userData=await mkdtemp(join(tmpdir(),'carrossell-render-proof-'));
const env={...process.env,PACTO_USER_DATA:userData,PACTO_AUTOPILOT_NO_TASKS:'1',PACTO_NOTICES_URL:'http://127.0.0.1:9/notices.json',PACTO_PROOF_RENDER:'1'};delete env.ELECTRON_RUN_AS_NODE;
const ok=name=>console.log('✔',name);
const app=await _electron.launch({args:['.'],cwd:root,env});
try{
  await app.firstWindow();
  const run=(failFirst)=>app.evaluate(async(_electron,{folder,fontsDir,failFirst})=>{
    const r=globalThis.__pactoCreateRenderer({folder,fontsDir,failFirst});
    try{const png=await r.png('<!doctype html><html><body style="margin:0;background:#ff5a36"><h1>Card</h1></body></html>',{width:270,height:338});return {bytes:png.length,head:[...png.subarray(1,4)].map(c=>String.fromCharCode(c)).join('')};}
    catch(error){return {error:error.message};}
  },{folder:join(userData,'render'),fontsDir:join(root,'node_modules','@fontsource','archivo','files'),failFirst});
  const clean=await run(0);assert.equal(clean.head,'PNG');ok(`sem falha: PNG com ${clean.bytes} bytes`);
  // Caso do cliente: a pasta não aceita .html (aqui, um caminho dentro de um arquivo, onde nada pode ser criado).
  const blocked=await app.evaluate(async(_electron,{folder,fontsDir})=>{
    const r=globalThis.__pactoCreateRenderer({folder,fontsDir});
    try{const png=await r.png('<!doctype html><body style="margin:0;background:#1d4ed8">Card</body>',{width:270,height:338});return {head:png.subarray(1,4).toString()};}catch(error){return {error:error.message};}
  },{folder:join(root,'package.json','render'),fontsDir:join(root,'node_modules','@fontsource','archivo','files')});
  assert.equal(blocked.head,'PNG',blocked.error);ok('pasta de arquivos inutilizável: o card sai pela memória, sem gravar .html');
  const fonts=await app.evaluate(async(_electron,{folder,fontsDir})=>{
    const r=globalThis.__pactoCreateRenderer({folder,fontsDir});
    const html=`<!doctype html><style>@font-face{font-family:"Archivo Studio";font-weight:800;src:url("${r.fonts.archivo800}") format("woff2")}body{margin:0;font:800 40px "Archivo Studio"}</style><body>Card</body>`;
    const data=await r.pdf(html,{width:270,height:338});return {embedded:r.fonts.archivo800.startsWith('data:font/woff2;base64,'),pdf:data.subarray(0,4).toString(),archivo:data.toString('latin1').includes('Archivo')};
  },{folder:join(userData,'render'),fontsDir:join(root,'node_modules','@fontsource','archivo','files')});
  assert.ok(fonts.embedded);assert.equal(fonts.pdf,'%PDF');assert.ok(fonts.archivo,'a fonte Archivo não entrou no PDF');ok('fontes embutidas no HTML: o PDF sai com a Archivo');
  const twice=await run(2);assert.equal(twice.head,'PNG');ok(`2 falhas pela memória: o card sai na 3ª tentativa, por arquivo (${twice.bytes} bytes)`);
  const thrice=await run(3);assert.equal(thrice.head,'PNG');ok(`3 falhas: o card sai na 4ª tentativa (${thrice.bytes} bytes)`);
  const all=await run(4);assert.match(all.error,/depois de 4 tentativas/);assert.match(all.error,/Feche o Carrossell/);ok(`4 falhas: mensagem clara (${all.error.slice(0,90)}…)`);
  assert.deepEqual(await readdir(join(userData,'render')).catch(()=>[]),[]);ok('nenhum arquivo temporário sobra na pasta render');
}finally{const proc=app.process();await Promise.race([app.close().catch(()=>{}),new Promise(r=>setTimeout(r,8000))]);if(proc.exitCode===null)proc.kill();await rm(userData,{recursive:true,force:true}).catch(()=>{});}
process.exit(process.exitCode||0);
