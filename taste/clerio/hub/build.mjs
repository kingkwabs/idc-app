// Run with Node after installing the hub's existing dependencies. No server or API required.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { build } from '../../../idc-operations-hub/node_modules/esbuild/lib/main.js'

const folder = fileURLToPath(new URL('.', import.meta.url))
const read = (file) => readFileSync(resolve(folder, file), 'utf8')
const modules = resolve(folder, '../../../idc-operations-hub/node_modules')
const canvas = read('../index.html')
const tokens = canvas.match(/<style id="values">([\s\S]*?)<\/style>/)[1]
const wheel = canvas.match(/<div class="wheel">\s*(<svg[\s\S]*?<\/svg>)/)[1]
const font = readFileSync(resolve(folder, '../fonts/urbanist.woff2')).toString('base64')
const fontStyle = read('../fonts/fonts.css').replace('urbanist.woff2', 'data:font/woff2;base64,' + font)
const { outputFiles } = await build({
  entryPoints: [resolve(folder, 'app.jsx')],
  write: false,
  bundle: true,
  minify: true,
  format: 'iife',
  jsx: 'automatic',
  nodePaths: [modules],
  loader: { '.svg': 'text' },
  define: { 'process.env.NODE_ENV': '"production"', GLASS_FAN: JSON.stringify(wheel) },
})
const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>IDC Energy · Operations Hub · Concept</title>
<style>${fontStyle}\n${tokens}\n${read('hub.css')}\n${read('register.css')}\n${read('detail.css')}\n${read(
  'entry.css'
)}</style>
</head><body><div id="root"></div>
<script>${outputFiles[0].text}</script>
<!--
${read('../fonts/OFL.txt')}
${['lucide-react', 'react', 'react-dom', 'scheduler']
  .map((name) => read(modules + '/' + name + '/LICENSE'))
  .join('\n')}
-->
</body></html>`
writeFileSync(resolve(folder, '../hub.html'), html)
