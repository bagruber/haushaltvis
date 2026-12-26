// Rauchtest über einen fertigen Build, vor dem Upload.
//
//   node scripts/rauchtest.mjs dist            Ratsversion (GitHub Pages)
//   node scripts/rauchtest.mjs dist-buerger    Bürgerversion (moosburg.eu)
//
// tsc, die Tests und ein grüner Build sagen nichts darüber, ob eine Seite im
// Browser steht. Dieser Lauf serviert den Ordner per `vite preview`, öffnet
// Adressen im selben Chromium, das die Vorschaukarten rendert, und bricht ab,
// wenn eine davon
//
//   - einen Laufzeitfehler wirft oder einen in die Konsole schreibt,
//   - keine Überschrift in #inhalt bekommt,
//   - auf eine andere Adresse weiterleitet (die App kennt sie dann nicht),
//   - eine eigene Datei nicht bekommt (400 oder mehr, oder index.html an ihrer Stelle).
//
// Die Adressen sind die Ordner mit index.html, die karten.mjs geschrieben
// hat, also genau das, was ausgeliefert wird. Das sind über 5.000, fast alle
// Haushaltsstellen, die dieselbe Seite mit anderer Kennung zeigen. Geprüft
// wird deshalb jede Seitenart: Gruppen bis zwölf Adressen ganz (Startseite,
// Erkunden, Einzelpläne, Kostenblöcke, Überblick), von den großen (Bereiche,
// Einrichtungen, Einnahmearten, Gesamtliste, Glossar, Haushaltsstellen) je
// die erste, mittlere und letzte. Ein Fehler, der nur eine einzelne
// Haushaltsstelle trifft, fällt hier nicht auf.
//
// Nicht geprüft: Bedienung (Jahr wechseln, Suche, Filter), die Vorschaukarten
// selbst und die Bürgerprüfung, die macht buerger.mjs.
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { findeChromium } from './lib/rendern.mjs'

const ordner = process.argv[2]
if (!ordner) {
  console.error('Aufruf: node scripts/rauchtest.mjs <ordner>   (z. B. dist)')
  process.exit(1)
}
const wurzel = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const GANZ = 12

// Der base-Pfad steht im gebauten index.html: /haushaltvis/ auf Pages,
// /haushalt/ auf moosburg.eu. /assets/zaehler.js gehört der Domain, der
// längste Präfix gewinnt.
const start = fs.readFileSync(path.join(ordner, 'index.html'), 'utf8')
const base = [...start.matchAll(/(?:src|href)="([^"]*?)assets\//g)]
  .map((m) => m[1])
  .sort((a, b) => b.length - a.length)[0]

// Ordner mit index.html, nach ihrem Elternordner gruppiert.
const gruppen = new Map()
;(function lauf(rel) {
  for (const e of fs.readdirSync(path.join(ordner, rel), { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    const unter = `${rel}${e.name}/`
    if (fs.existsSync(path.join(ordner, unter, 'index.html'))) {
      if (!gruppen.has(rel)) gruppen.set(rel, [])
      gruppen.get(rel).push(unter)
    }
    lauf(unter)
  }
})('')
const pfade = ['']
for (const liste of gruppen.values()) {
  liste.sort()
  pfade.push(...(liste.length <= GANZ ? liste : [liste[0], liste[liste.length >> 1], liste[liste.length - 1]]))
}

const exe = findeChromium()
if (!exe) {
  console.error('Chromium nicht gefunden. Einmal installieren mit:')
  console.error('  pnpm exec playwright-core install chromium')
  process.exit(1)
}

const port = await new Promise((ok, nein) => {
  const probe = net.createServer()
  probe.once('error', nein)
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => ok(port))
  })
})
const herkunft = `http://127.0.0.1:${port}`

const server = spawn(
  process.execPath,
  [path.join(wurzel, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', ordner,
    '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--base', base],
  { cwd: wurzel, stdio: 'ignore' },
)

let auffaellig = 0
let browser
try {
  for (let seit = Date.now(); ;) {
    try {
      if ((await fetch(herkunft + base)).ok) break
    } catch {
      // Server startet noch
    }
    if (Date.now() - seit > 30000) throw new Error('vite preview antwortet nicht')
    await new Promise((r) => setTimeout(r, 200))
  }

  browser = await chromium.launch({ executablePath: exe, headless: true })
  const seite = await browser.newPage({ viewport: { width: 1280, height: 860 } })

  let fehler = []
  seite.on('pageerror', (e) => fehler.push(`Laufzeitfehler: ${e.message.slice(0, 200)}`))
  // Ein 404 meldet der response-Handler mit Adresse, die Konsolenzeile dazu wäre doppelt.
  seite.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) fehler.push(`Konsole: ${m.text().slice(0, 200)}`)
  })
  // `vite preview` beantwortet eine fehlende Datei mit index.html und 200.
  // Eine eigene Datei, die als HTML kommt, obwohl sie nicht die Seite ist, fehlt also.
  // entwurf.json darf fehlen: Ohne laufenden Entwurf räumt etl/build_web.py sie weg.
  seite.on('response', (r) => {
    if (!r.url().startsWith(herkunft + base)) return
    const pfad = r.url().slice(herkunft.length)
    if (r.status() >= 400) fehler.push(`${r.status()} ${pfad}`)
    else if (
      r.request().resourceType() !== 'document' &&
      (r.headers()['content-type'] ?? '').includes('text/html') &&
      !pfad.endsWith('/data/entwurf.json')
    ) fehler.push(`fehlt: ${pfad}`)
  })

  for (const pfad of pfade) {
    fehler = []
    await seite.goto(herkunft + base + pfad, { waitUntil: 'load', timeout: 30000 })
    const titel = await seite
      .waitForFunction(() => document.querySelector('#inhalt h1')?.innerText.trim(), null, { timeout: 10000 })
      .then(() => true, () => false)
    // Diagramme zeichnen nach dem ersten Bild, ein Fehler darin käme sonst zu spät.
    await seite.waitForTimeout(400)

    if (!titel) fehler.push('keine Überschrift in #inhalt')
    const jetzt = new URL(seite.url()).pathname.replace(/\/$/, '')
    if (jetzt !== (base + pfad).replace(/\/$/, '')) fehler.push(`leitet weiter nach ${jetzt.slice(base.length - 1) || '/'}`)

    if (fehler.length) {
      auffaellig++
      console.log('/' + pfad)
      for (const f of [...new Set(fehler)].slice(0, 6)) console.log(`    ${f}`)
    }
  }
} finally {
  await browser?.close()
  server.kill()
}

console.log(`${pfade.length} von ${[...gruppen.values()].reduce((n, l) => n + l.length, 1)} Adressen geprüft, ${auffaellig} auffällig`)
process.exit(auffaellig ? 1 : 0)
