import { getDocument, GlobalWorkerOptions, TextLayer } from './vendor/pdf.mjs';

GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.mjs', import.meta.url).href;
const pages = document.getElementById('pages');
const status = document.getElementById('status');
const zoom = document.getElementById('zoom');
let pdf;
let loadingTask;
let busy = false;

async function render() {
  pages.replaceChildren();
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale: Number(zoom.value) });
    const container = document.createElement('section');
    container.className = 'pdf-page';
    container.style.width = `${viewport.width}px`;
    container.style.height = `${viewport.height}px`;
    container.style.setProperty('--scale-factor', viewport.scale);
    container.style.setProperty('--total-scale-factor', viewport.scale);
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width * devicePixelRatio);
    canvas.height = Math.ceil(viewport.height * devicePixelRatio);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    const text = document.createElement('div');
    text.className = 'textLayer';
    container.append(canvas, text);
    pages.append(container);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport,
      transform: [devicePixelRatio, 0, 0, devicePixelRatio, 0, 0] }).promise;
    await new TextLayer({ textContentSource: await page.getTextContent(), container: text, viewport }).render();
  }
  status.textContent = `${pdf.numPages} page(s). Highlight a word or phrase for an explanation.`;
}

async function load(data, name) {
  if (busy) return;
  busy = true;
  zoom.disabled = true;
  status.textContent = 'Loading PDF…';
  try {
    await loadingTask?.destroy();
    loadingTask = getDocument({ data, isEvalSupported: false,
      cMapUrl: new URL('./vendor/cmaps/', import.meta.url).href, cMapPacked: true,
      standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href,
      wasmUrl: new URL('./vendor/wasm/', import.meta.url).href });
    pdf = await loadingTask.promise;
    document.title = `${name} — Explain It`;
    await render();
  } catch (error) {
    pages.replaceChildren();
    status.textContent = `Could not open this PDF: ${error.message}. Try choosing the downloaded file with Open PDF.`;
  } finally { busy = false; zoom.disabled = false; }
}

document.getElementById('file').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (file) await load(new Uint8Array(await file.arrayBuffer()), file.name);
});
zoom.addEventListener('change', async () => {
  if (!pdf || busy) return;
  busy = true;
  zoom.disabled = true;
  try { await render(); }
  catch (error) { status.textContent = `Could not render PDF: ${error.message}`; }
  finally { busy = false; zoom.disabled = false; }
});

let source;
try { source = new URL(decodeURIComponent(location.hash.slice(1))); } catch {}
if (source && ['https:', 'http:', 'file:'].includes(source.protocol)) {
  (async () => {
    try {
      status.textContent = 'Opening PDF…';
      const response = await fetch(source.href, { credentials: 'include' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await load(new Uint8Array(await response.arrayBuffer()), source.pathname.split('/').pop() || 'PDF');
    } catch (error) {
      status.textContent = source.protocol === 'file:'
        ? 'Chrome needs file access to open local PDFs automatically. Enable “Allow access to file URLs” in this extension’s details at chrome://extensions, then reopen the PDF. You can also choose the file above.'
        : `${error.message}. Use Open PDF to choose the downloaded file directly.`;
    }
  })();
}
