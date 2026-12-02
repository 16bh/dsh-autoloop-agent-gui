#!/usr/bin/env node
// Assemble client.js from the pieces in src/.
//
// src/assets.json holds the artwork as data URIs (regenerate it with
// scripts/build-assets.py after changing assets/), so building only needs Node.js.
// The output is deterministic: running it twice leaves client.js unchanged.

import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (name) => readFile(join(root, name), 'utf8')
const trimEnd = (text) => text.trimEnd()

// Match Python's json.dumps(value, ensure_ascii=False) so the output of this
// script is byte-identical to the original build.
const pythonJson = (value) => {
  if (typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(pythonJson).join(', ') + ']'
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).map(([key, item]) => JSON.stringify(key) + ': ' + pythonJson(item))
    return '{' + entries.join(', ') + '}'
  }
  return String(value)
}

const assets = JSON.parse(await read('src/assets.json'))
const [office, live, methods, metrics, css, html] = await Promise.all(
  ['src/office.js', 'src/live.js', 'src/live-methods.js', 'src/card-metrics.js', 'src/office.css', 'src/office.html'].map(read),
)

const art = { office: assets.office, sprites: assets.sprites }
const markup = html.replace('MARK_DATA', () => assets.mark)
const combined = trimEnd(methods) + '\n\n' + trimEnd(metrics)

let client = office
client = client.replace('LIVE_SOURCE', () => trimEnd(live))
client = client.replace('LIVE_METHODS', () => combined)
for (const [marker, value] of [
  ['ASSET_DATA', art],
  ['OFFICE_CSS', css],
  ['OFFICE_MARKUP', markup],
]) {
  client = client.replace(marker, () => pythonJson(value))
}

await writeFile(join(root, 'client.js'), client)