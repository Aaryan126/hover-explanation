import { chromium } from 'playwright';
const ARTICLE = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Photosynthesis</title></head><body><div id="article"><p>Photosynthesis is the process.</p></div></body></html>`;
const url = `data:text/html;charset=utf-8,${encodeURIComponent(ARTICLE)}`;
const context = await chromium.launch({ headless: true });
const page = await context.newPage();
await page.goto(url, { timeout: 30000 }).catch((e) => console.log('goto err:', e.message.slice(0, 80)));
console.log('title:', await page.title().catch(() => 'n/a'));
console.log('has #article p:', await page.evaluate(() => Boolean(document.querySelector('#article p'))).catch((e) => 'eval fail: ' + e.message.slice(0, 80)));
await context.close();
