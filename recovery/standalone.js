// Build the public, network-free edition. Remove operator controls and handler.
import { readFileSync, writeFileSync } from 'node:fs'
const read = (name) =>
  readFileSync(new URL('./public/' + name, import.meta.url), 'utf8')
const state = read('state.js').replaceAll('export ', '')
const lab = read('app.js')
  .replace(/^import .*\n/, '')
  .split("$('#ops').hidden =")[0]
const page = read('index.html')
  .replace(
    '<head>',
    `<head>\n    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'">`,
  )
  .replace(
    /<link[^>]*style.css[^>]*>/,
    '<style>' + read('style.css') + '</style>',
  )
  .replace(
    /<script type="module"[^>]*><\/script>/,
    () => '<script>' + state + '\n' + lab + '\nrender()</script>',
  )
  .replace(/<form hidden>[\s\S]*?<\/form>/, '<section hidden></section>')
  .replace("$('form').hidden = !local", '')
  .replace("$('input').value = ''", '')
if (/fetch\(|<input|<form|src=|authorization:|type="module"/.test(page))
  throw Error('Unexpected interactive content')
writeFileSync('bursar-lab.html', page.replace(/ +$/gm, ''))
