import { BrowserWindow, protocol } from 'electron';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

// Renderiza o HTML dos modelos numa janela oculta: o PNG e o PDF saem iguais à prévia.
// A página vem da memória, por um endereço interno do app (carrossell-render://), e as fontes vão
// embutidas no próprio HTML. Assim nada é gravado em disco: no Windows, antivírus e o próprio sistema
// às vezes travam ou apagam um .html recém-criado e a janela falha ao abri-lo (ERR_FAILED), em todas
// as pastas. O arquivo temporário fica só como último recurso, se a página da memória falhar.
export const RENDER_SCHEME = 'carrossell-render';
const pages = new Map();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function serveFromMemory() {
  if (protocol.isProtocolHandled(RENDER_SCHEME)) return;
  protocol.handle(RENDER_SCHEME, (request) => {
    const id = request.url.split(/[?#]/)[0].split('/').pop().replace(/\.html$/, '');
    const html = pages.get(id);
    // Página desconhecida: a requisição falha e a janela trata como falha de abertura.
    if (html === undefined) throw new Error(`render: página ${id} não encontrada`);
    return new Response(html, { headers: { 'content-type': 'text/html;charset=utf-8', 'cache-control': 'no-store' } });
  });
}
const fontData = (fontsDir, name) => `data:font/woff2;base64,${readFileSync(join(fontsDir, name)).toString('base64')}`;
export function createRenderer({ folder, fontsDir, failFirst = 0 }) {
  serveFromMemory();
  const fonts = {
    archivo500: fontData(fontsDir, 'archivo-latin-500-normal.woff2'),
    archivo800: fontData(fontsDir, 'archivo-latin-800-normal.woff2'),
  };
  // Duas tentativas pela memória; depois o caminho antigo, por arquivo, na pasta do app e na do sistema.
  const sources = ['memory', 'memory', folder, join(tmpdir(), 'carrossell-render')];
  let queue = Promise.resolve(), forcedFailures = failFirst;
  async function attempt(source, html, { width, height }, work) {
    const id = randomUUID();
    let file = null;
    if (source === 'memory') pages.set(id, html);
    else {
      await mkdir(source, { recursive: true });
      file = join(source, `${id}.html`);
      await writeFile(file, html, 'utf8');
    }
    const win = new BrowserWindow({ show: false, width, height, useContentSize: true, enableLargerThanScreen: true, paintWhenInitiallyHidden: true, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', (event) => event.preventDefault());
      win.setContentSize(width, height);
      try {
        // Só em desenvolvimento: simula a falha de abertura para provar as novas tentativas.
        if (forcedFailures > 0) {
          forcedFailures--;
          if (file) await win.loadFile(`${file}.ausente`);
          else await win.loadURL(`${RENDER_SCHEME}://card/ausente.html`);
        }
        if (file) await win.loadFile(file);
        else await win.loadURL(`${RENDER_SCHEME}://card/${id}.html`);
      } catch (error) { error.loadFailure = true; throw error; }
      await win.webContents.executeJavaScript('document.fonts.ready.then(()=>true)', true).catch(() => true);
      await new Promise((resolve) => setTimeout(resolve, 120));
      return await work(win);
    } finally {
      win.destroy();
      pages.delete(id);
      if (file) await rm(file, { force: true }).catch(() => {});
    }
  }
  async function withPage(html, size, work) {
    let last;
    for (let i = 0; i < sources.length; i++) {
      try { return await attempt(sources[i], html, size, work); }
      catch (error) {
        if (!error?.loadFailure) throw error;
        last = error;
        console.error(`[render] tentativa ${i + 1} (${sources[i] === 'memory' ? 'memória' : 'arquivo'}) falhou: ${error.message}`);
        if (i < sources.length - 1) await pause(500 * (i + 1));
      }
    }
    throw new Error(`Não foi possível montar a imagem do card depois de ${sources.length} tentativas. Feche o Carrossell pela bandeja, abra de novo e tente outra vez. (${last?.message || 'erro desconhecido'})`);
  }
  // Uma renderização por vez: janelas ocultas em paralelo disputam memória.
  const serial = (task) => { const next = queue.then(task, task); queue = next.catch(() => {}); return next; };
  return {
    fonts,
    webpPixels(bytes) {
      const dataUrl = `data:image/webp;base64,${bytes.toString('base64')}`;
      const html = `<!doctype html><img src="${dataUrl}" alt="">`;
      return serial(() => withPage(html, { width: 9, height: 8 }, win =>
        win.webContents.executeJavaScript(`(async () => {
          const image = document.querySelector('img');
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = 9;
          canvas.height = 8;
          const context = canvas.getContext('2d');
          context.drawImage(image, 0, 0, 9, 8);
          return Array.from(context.getImageData(0, 0, 9, 8).data);
        })()`)
      )).catch(cause => { throw new Error('Não foi possível ler a imagem.', { cause }); });
    },
    png(html, size) {
      return serial(() => withPage(html, size, async (win) => {
        const image = await win.webContents.capturePage({ x: 0, y: 0, width: size.width, height: size.height });
        const resized = image.getSize().width === size.width ? image : image.resize({ width: size.width, height: size.height, quality: 'best' });
        return resized.toPNG();
      }));
    },
    pdf(html, size) {
      return serial(() => withPage(html, size, (win) => win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' }, pageSize: { width: size.width / 96, height: size.height / 96 } })));
    },
  };
}
