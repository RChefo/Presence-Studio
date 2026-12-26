// Inlines fonts, artwork, icons and the shared script into a.html, b.html and c.html. Run: node build.mjs [path-to-@phosphor-icons/core/assets]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), out = path.dirname(here), rd = (f) => fs.readFileSync(path.join(here, f), 'utf8');
const assets = process.argv[2], iconFile = path.join(here, 'icons.json');
const cache = fs.existsSync(iconFile) ? JSON.parse(fs.readFileSync(iconFile, 'utf8')) : {};
for (const d of ['a', 'b', 'c']) {
  if (!fs.existsSync(path.join(here, `${d}.html`))) continue;
  let h = rd(`${d}.html`);
  const slot = (n) => (new RegExp(`<template data-slot="${n}">([\\s\\S]*?)</template>\\s*`).exec(h) ?? ['', ''])[1];
  const brand = slot('brand').replaceAll('<!--@trays-->', slot('trays')), empty = slot('empty');
  h = h.replace(/<template data-slot[\s\S]*?<\/template>\s*/g, '').replace(/<!--@include (\S+)-->/g, (_, f) => rd(f)).replace('<!--@brand-->', brand).replace('<!--@empty-->', empty);
  const core = rd('core.js'), base = /data-icons="(\w+)"/.exec(h)[1], filled = new Set((/data-fill="([^"]*)"/.exec(h)?.[1] ?? '').split(' '));
  const used = new Set([...(h + core).matchAll(/(?:#i-|\{\{i:|small: ')([a-z-]+)/g)].map((m) => m[1]));
  h = h.replace(/\{\{i:([a-z-]+)\}\}/g, (_, n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`);
  const sprite = [...used].sort().map((n) => { const weight = filled.has(n) ? 'fill' : base, k = `${weight}/${n}`;
    if (!cache[k]) { if (!assets) throw Error(`icon ${k} is not cached; pass the Phosphor assets folder`);
      const s = fs.readFileSync(path.join(assets, weight, weight === 'regular' ? `${n}.svg` : `${n}-${weight}.svg`), 'utf8');
      cache[k] = s.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, ''); }
    return `<symbol id="i-${n}" viewBox="0 0 256 256" fill="currentColor">${cache[k]}</symbol>`; }).join('');
  h = h.replace('<!--@sprite-->', `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${rd('art.svg').replace(/\n/g, '')}${sprite}</svg>`)
    .replace('/*@core*/', () => core)
    .replace(/url\(@fonts\/([\w.-]+)\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(here, 'fonts', f)).toString('base64')})`);
  fs.writeFileSync(path.join(out, `${d}.html`), h); console.log(d, (h.length / 1024).toFixed(0) + ' KB', used.size + ' icons');
}
fs.writeFileSync(iconFile, JSON.stringify(cache, null, 1));
