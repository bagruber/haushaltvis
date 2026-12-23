# Haushalt Moosburg

Der Haushalt der Stadt Moosburg a. d. Isar — interaktiv und verständlich
aufbereitet. Wohin fließt das Geld, woher kommt es, und wie entwickeln sich
einzelne Posten über die Jahre? Statt PDF-Tabellen und Aktenzeichen: Themen,
Diagramme und ein „Wofür zahle ich?"-Rechner.

🔗 **Live:** [bagruber.github.io/haushaltvis](https://bagruber.github.io/haushaltvis/)

> ⚠️ **Hinweis:** Dieses Projekt ist eine **private Eigenentwicklung**, nicht
> offiziell durch die Stadt Moosburg beauftragt oder freigegeben. Bei den
> Erklärungstexten, der thematischen Zuordnung und dem Glossar hat **teilweise
> KI unterstützt**; dort können vereinzelt Fehler enthalten sein. Die
> Haushaltsdaten selbst bringen Python-Skripte (`etl/`) in Form, die Beträge der
> Haushaltsstellen bleiben dabei unverändert. Im Zweifel ist der offizielle
> Haushaltsplan der Stadt verbindlich. Wünsche, Bug-Reports und Datenanfragen
> gerne als [GitHub-Issue](https://github.com/bagruber/haushaltvis/issues).
> Aufrufe werden ohne Cookies gezählt, nur auf moosburg.eu.

## Was zeigt die App?

Zwei parallele Sichten auf dieselben Daten:

- **Erkunden (kameral):** der ganze Haushalt als Flussdiagramm — Einnahmen links,
  Ausgaben nach Einzelplänen rechts. Von dort eine Ebene tiefer in Einzelpläne,
  Unterabschnitte (Einrichtungen) und einzelne Posten.
- **Themen:** elf bürgernahe Themen (Kinder & Jugend, Bildung, Mobilität,
  Umwelt …) als Überblick (Sunburst / Kreise / Treemap), je mit Geldfluss,
  Zeitverlauf und größten Posten. Ein Posten kann mehreren Themen zugeordnet sein.
- **Einnahmen** nach Art (Steuern, Zuweisungen, Gebühren …) mit Steuer-Zeitverlauf.
- **Investitionen** (Vermögenshaushalt): Brutto → Förderung → Netto-Eigenanteil,
  inkl. gestapeltem Mehrjahres-Verlauf.
- **Wofür zahle ich?** — schätzt aus Einkommen- und Grundsteuer den kommunalen
  Beitrag und verteilt ihn anteilig auf die Themen.
- **Stichjahr-Slider**, Suche, Glossar-Tooltips und eine
  [Methodik-Seite](https://bagruber.github.io/haushaltvis/methodik).

Vier Ebenen ziehen sich durch: **Gesamthaushalt → Einzelplan → Unterabschnitt →
Einzelposten**, jeweils verlinkt; Themen sind eine zusätzliche Schicht darüber.

## Stack

Bewusst minimal — läuft rein statisch auf GitHub Pages, ohne Backend. Auf
moosburg.eu werden die Aufrufe ohne Cookies gezählt ([PLATTFORM.md](PLATTFORM.md)).

- **[Vite](https://vite.dev) 6** + **React 19** + **React Router 7** + **TypeScript**
- **[Tailwind CSS v4](https://tailwindcss.com)** via `@tailwindcss/vite`
- **[Apache ECharts](https://echarts.apache.org)** + **[d3-hierarchy](https://d3js.org)**
  für die Visualisierungen
- **Python** (openpyxl, pyyaml) für die Daten-Pipeline (`etl/`)

## Lokal entwickeln

```bash
npm install
npm run dev        # Dev-Server auf http://localhost:5173
npm run build      # Produktions-Build nach dist/
npm run typecheck  # nur tsc, kein Build
npm run test       # Konsistenz-Tests der Selektoren gegen die echten Daten
npm run data       # Daten neu erzeugen (Python, siehe unten)
```

## Daten-Pipeline

Aus den AKDB-Excel-Exporten der Stadt (`haushaltsplaene/`) werden statische
JSONs gebaut. Alles skriptbasiert und reproduzierbar:

```bash
python etl/ingest.py     # Excel → kanonische Faktentabelle (data/processed/budget.json), dazu finanzplan.json
python etl/entwurf.py    # Arbeitsplan → Entwurf des kommenden Jahres (entwurf.json), entfällt nach dem Beschluss
python etl/erlaeuterungen.py  # gesichtete Erläuterungen der Kämmerei (erlaeuterungen.json)
python etl/classify.py   # Themen-Zuordnung laut etl/taxonomy.yaml
python etl/zwischenstand.py   # Stichtags-Auswertungen (zwischenstand.json)
python etl/build_web.py  # minifizierte JSONs nach public/data/
# Hilfen:
python etl/trace.py            # Posten → Frontend-Routen (data/processed/trace.csv)
python etl/review_taxonomy.py  # Thema → Bereich → Einrichtung (Review-Markdown)
```

Von Hand pflegbar (kein Code nötig): `etl/taxonomy.yaml` (Themen + Zuordnung),
`etl/labels.yaml` (Bereichsnamen), `etl/context.yaml` (Einwohner + Inflation),
`etl/einleitungen.yaml` (Einzelplan-Texte), `etl/glossar.yaml`, `etl/events.yaml`,
`etl/beschluesse.yaml` (wann ein Haushalt beschlossen und genehmigt wurde).
Ein neuer Jahrgang: Excel ablegen → `npm run data` → committen.

Ein beschlossener Haushalt, den der Langexport noch nicht enthält, kommt als
`haushaltsplaene/akdb/<Jahr>.xlsx` (Blatt `<Jahr>`, Spalten wie im Arbeitsplan)
und mit dem Beschlussdatum in `etl/beschluesse.yaml`. Er bringt nur Ansätze.
Solange `genehmigt` leer ist, sagt die App „beschlossen, aber noch nicht
genehmigt“; das Datum der Genehmigung dort nachtragen. Sobald ein Langexport
das Jahr enthält, gilt der.

## Einmal bauen, dann Dateien tauschen

Die App lädt ihre Daten zur Laufzeit aus `data/*.json` — nichts ist ins
JavaScript eingebacken. Ein einmal gebauter Ordner (`dist/`) kann daher
**ohne neuen Build aktualisiert** werden, indem man die Dateien in `data/`
ersetzt: die Rohdaten (`budget.json`) und die thematische Zuordnung
(`zuordnung.json`, Export des Werkzeugs `/intern/zuordnung`, gewinnt über die
Standard-Zuordnung). Schema und Ablauf: **[DATENFORMAT.md](DATENFORMAT.md)**.

## Projektstruktur

```
etl/             Python-Daten-Pipeline + editierbare YAMLs
haushaltsplaene/ AKDB-Quell-Exporte (Excel/PDF) — lokal, NICHT im Repo
  akdb/          Langexporte, liest etl/ingest.py (jüngstes Endjahr gewinnt),
                 dazu <Jahr>.xlsx: beschlossene Haushalte nach dem Langexport
  zwischenstand/ Stichtags-Auswertungen, liest etl/zwischenstand.py (alle)
  arbeitsplan/   Arbeitsplan der Kämmerei, liest etl/entwurf.py (jüngster Stand)
  archiv/        frühere Entwürfe und Einzelauswertungen
public/data/     fertige JSONs für die Web-App
src/lib/         Daten-Laden, Typen, Selektoren, Farben
src/components/  Charts, Layout, Suche, Timeline, Glossar
src/pages/       die Seiten/Routen
scripts/         Vorschaukarten je Adresse (laeuft nach `vite build`)
```

Die Roh-Exporte unter `haushaltsplaene/` sind bewusst nicht eingecheckt; die
fertig aufbereiteten Daten liegen in `public/data/` bzw. `data/processed/`.

## Zwei Versionen aus einem Stand

| | Ratsversion | Bürgerversion |
|---|---|---|
| Für | Stadtrat und Verwaltung | Bürgerinnen und Bürger |
| Adresse | bagruber.github.io/haushaltvis | moosburg.eu/haushalt |
| Suchmaschinen | gesperrt (`noindex`) | erwünscht; `buerger.mjs` nimmt `noindex` heraus, `karten.mjs` schreibt `sitemap.xml` |
| Inhalt | alles, auch Entwurf, Finanzplan, Zwischenstände, Erläuterungen, Gesamtliste | nur Beschlossenes; von den Erläuterungen nur die Suchwörter |
| Deploy | `pages.yml`, automatisch bei Push auf `main` | `moosburg-eu.yml`, vorerst nur von Hand |

Die Bürgerversion baut mit `VITE_VARIANTE=buerger` (`src/lib/variante.ts`).
`scripts/buerger.mjs` entfernt danach die Daten, die dort nicht hingehören, und
bricht ab, wenn im fertigen Ordner noch etwas davon steht. Lokal:

```bash
VITE_VARIANTE=buerger pnpm exec vite build --base /haushalt/ --outDir dist-buerger
node scripts/buerger.mjs dist-buerger
SITE_URL=https://moosburg.eu VITE_VARIANTE=buerger node scripts/karten.mjs dist-buerger
node scripts/buerger.mjs dist-buerger --pruefen
```

Adressen, Deploy und was dabei bricht: [PLATTFORM.md](PLATTFORM.md).

`pnpm build` baut die App und legt danach mit `node scripts/karten.mjs dist`
fuer jede teilbare Adresse eine eigene HTML-Datei mit eigener Vorschaukarte ab
(Messenger lesen nur die Metazeilen der Datei, die unter der Adresse liegt).
Gerendert wird in einem lokalen Chromium; einmalig:

```bash
pnpm exec playwright-core install chromium
```

Wird spaeter nur `data/` getauscht, erzeugt `pnpm karten` die Karten auf dem
fertigen Ordner neu, ohne die App neu zu bauen.

## Hosting-Portabilität & Doppik

Die App ist ein rein statischer Build: `npm run build` erzeugt einen Ordner
(`dist/`), der auf **jedem beliebigen Webspace** läuft — GitHub Pages ist nur
der Prototyp-Standort. Für einen Umzug (z. B. auf städtisches Hosting) genügt
es, in `vite.config.ts` das `base` anzupassen; Router und Datenpfade folgen
automatisch. Es gibt keinen Server, keine Datenbank und keine externen Dienste
(auch die Schriften sind eingebettet).

Die Pipeline trennt Rohdaten → Klassifikation → Darstellung strikt. Eine
spätere Umstellung der Stadt auf **Doppik** ersetzt nur die unterste Schicht
(`etl/ingest.py`); Themen-Taxonomie und Frontend sind buchungslogik-agnostisch.

## Geschwister-Apps

Teil einer kleinen Familie von Transparenz-Anwendungen für Moosburg:

- **[bagruber/council](https://github.com/bagruber/council)** — Stadtrats-Transparenz
- **[bagruber/datahub](https://github.com/bagruber/datahub)** — Daten-Dashboards
- **bagruber/haushaltvis** *(dieses Repo)* — Haushaltsvisualisierung
