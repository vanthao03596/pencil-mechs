import { App } from './app';

const q = new URLSearchParams(location.search);
if (import.meta.env.DEV && q.has('dev')) void import('./dev/look').then((m) => m.look());
else {
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) { const p = document.createElement('p'); p.style.cssText = 'font:20px sans-serif;padding:40px'; p.textContent = 'Pencil Mechs needs WebGL 2. Please try a current version of Chrome, Edge, Firefox or Safari.'; document.body.append(p); }
  else { const app = new App(); app.start(); if (import.meta.env.DEV) { (window as unknown as { game: App }).game = app; void import('./dev/bot').then((m) => ((window as unknown as { Bot: unknown }).Bot = m.Bot)); } }
}
