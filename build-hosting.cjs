const fs = require('node:fs');
const path = require('node:path');
const output = path.join(__dirname, 'build-bila-cuti');
const assets = ['icon.svg', 'manifest.webmanifest', 'share.png', 'sw.js'];
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')
  .replaceAll('https://haluelaw-oss.github.io/Bila-cuti/', 'https://bila-cuti.web.app/');
if (!html.includes('property="og:url" content="https://bila-cuti.web.app/"') ||
    !html.includes('property="og:image" content="https://bila-cuti.web.app/share.png"')) {
  throw new Error('Check the Firebase preview URLs before deploying.');
}
fs.mkdirSync(output, {recursive: true});
for (const entry of fs.readdirSync(output, {withFileTypes: true})) {
  if (!entry.isFile() || ![...assets, 'index.html'].includes(entry.name)) {
    throw new Error('Unexpected file in hosting output: ' + entry.name);
  }
}
for (const file of assets) fs.copyFileSync(path.join(__dirname, file), path.join(output, file));
fs.writeFileSync(path.join(output, 'index.html'), html);
