import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Puts the script into the page, so that dist/index.html is the whole game and also opens straight from disk.
 *  The files in public/ are only icons and the picture for link previews. */
function singleFile(): Plugin {
  return {
    name: 'single-file', apply: 'build', enforce: 'post',
    generateBundle(_options, bundle) {
      const page = bundle['index.html'];
      if (!page || page.type !== 'asset') return;
      let html = String(page.source);
      const license = readFileSync('node_modules/three/LICENSE', 'utf8').trim(); // the bundler drops it, MIT asks to keep it
      for (const [name, item] of Object.entries(bundle)) {
        if (item.type !== 'chunk') continue;
        const tag = new RegExp(`\\s*<script[^>]*src="[^"]*${item.fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*></script>`);
        if (!tag.test(html)) continue;
        const code = item.code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
        html = html.replace(tag, '').replace('</body>', () => `<!--\nIncludes three.js (https://threejs.org)\n${license}\n-->\n<script type="module">\n${code}\n</script>\n</body>`);
        delete bundle[name];
      }
      page.source = html;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [singleFile()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1200, assetsInlineLimit: 1e6 },
});
