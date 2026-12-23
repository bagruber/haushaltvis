import { useEffect, useState } from "react";
import type { Budget, Data, EntwurfDatei, Erlaeuterungen, Fact, Labels, Posten, Themes, ThemeTag, BudgetEvent, Context } from "./types";
import { buerger } from "../variante";

// ── Loader (cached) ─────────────────────────────────────────────────────────
const base = import.meta.env.BASE_URL;
let cache: Promise<Data> | null = null;
let geladen: Data | null = null;

/** The data once loaded, without waiting: for click handlers that must stay synchronous. */
export const geladeneDaten = () => geladen;

/** Required file: a missing/broken response is a real error, not an empty default. */
function required<T>(path: string): Promise<T> {
  return fetch(`${base}${path}`).then((r) => {
    if (!r.ok) throw new Error(`Datendatei ${path} konnte nicht geladen werden (HTTP ${r.status}).`);
    return r.json() as Promise<T>;
  });
}

/** Optional file: missing/broken → the provided empty default (never an error). */
function optional<T>(path: string, empty: T): Promise<T> {
  return fetch(`${base}${path}`).then((r) => (r.ok ? (r.json() as Promise<T>) : empty)).catch(() => empty);
}

/**
 * Export shape of the classification tool (/intern/zuordnung). Drop this file in
 * as data/zuordnung.json and the app adopts it at runtime — no build needed.
 */
export interface Zuordnung {
  unterabschnitt?: { verwaltung?: Record<string, string[]>; vermoegen?: Record<string, string[]> };
  posten?: Record<string, string[]>;
}

function zuordnungHasContent(z: Zuordnung): boolean {
  const ua = z.unterabschnitt ?? {};
  return Object.keys(ua.verwaltung ?? {}).length > 0 || Object.keys(ua.vermoegen ?? {}).length > 0 || Object.keys(z.posten ?? {}).length > 0;
}

/**
 * Resolve per-Posten themes from a swapped-in Zuordnung: each Posten gets the
 * union of its own (hhst) tags and its Unterabschnitt (glz) tags for its Haushalt.
 */
function resolveAssignment(budget: Budget, z: Zuordnung): Record<string, ThemeTag[]> {
  const ua = z.unterabschnitt ?? {};
  const posten = z.posten ?? {};
  const out: Record<string, ThemeTag[]> = {};
  for (const p of Object.values(budget.posten)) {
    const level = p.haushalt === "vermoegen" ? ua.vermoegen : ua.verwaltung;
    const set = new Set<string>([...(level?.[p.glz] ?? []), ...(posten[p.hhst_id] ?? [])]);
    if (set.size) out[p.hhst_id] = [...set].map((theme) => ({ theme, weight: 1 }));
  }
  return out;
}

/**
 * Append the draft year from data/entwurf.json as one more year: its Ansatz as
 * facts without Ergebnis, its new Haushaltsstellen as Posten. Everything that
 * reads facts then knows the year, and `meta.entwurf` says it is a draft. Once
 * budget.json carries the year itself, the draft is ignored.
 */
export function mitEntwurf(budget: Budget, e: EntwurfDatei | null): Budget {
  if (!e?.ansatz || budget.meta.years.includes(e.jahr)) return budget;
  const facts: Fact[] = Object.entries(e.ansatz).map(([hhst_id, ansatz]) => ({
    hhst_id,
    year: e.jahr,
    ansatz,
    ergebnis: null,
    provisional: true,
  }));
  return {
    ...budget,
    meta: {
      ...budget.meta,
      years: [...budget.meta.years, e.jahr].sort((a, b) => a - b),
      entwurf: { jahr: e.jahr, stand: e.stand, quelle: e.quelle },
    },
    posten: { ...e.posten, ...budget.posten },
    facts: [...budget.facts, ...facts],
  };
}

const nurSuchwoerter = (e: Erlaeuterungen): Erlaeuterungen => ({
  ...e,
  stellen: Object.fromEntries(Object.entries(e.stellen).flatMap(([h, s]) => (s.such ? [[h, { such: s.such }]] : []))),
});

export function loadData(): Promise<Data> {
  if (!cache) {
    cache = Promise.all([
      required<Budget>("data/budget.json"),
      required<Themes>("data/themes.json"),
      optional<{ events: BudgetEvent[] }>("data/events.json", { events: [] }),
      optional<Labels>("data/labels.json", {}),
      optional<Context>("data/context.json", {}),
      optional<Record<string, string>>("data/einleitungen.json", {}),
      optional<Record<string, import("./types").GlossarEntry>>("data/glossar.json", {}),
      optional<Record<string, import("./types").Aggregator>>("data/aggregatoren.json", {}),
      optional<Zuordnung>("data/zuordnung.json", {}),
      // Die Bürgerversion liefert beides nicht aus und fragt auch nicht danach.
      buerger ? { staende: [] } : optional<{ staende: import("./types").Zwischenstand[] }>("data/zwischenstand.json", { staende: [] }),
      buerger ? null : optional<EntwurfDatei | null>("data/entwurf.json", null),
      buerger ? null : optional<Data["finanzplan"] | null>("data/finanzplan.json", null),
      optional<Erlaeuterungen | null>("data/erlaeuterungen.json", null),
    ]).then(([beschlossen, themes, ev, labels, context, einleitungen, glossar, aggregatoren, zuordnung, zwischenstand, entwurf, finanzplan, erlaeuterungen]) => {
      const budget = mitEntwurf(beschlossen, entwurf);
      // A dropped-in Zuordnung (from the tool) wins over the baked assignment.
      const merged: Themes =
        zuordnungHasContent(zuordnung)
          ? { ...themes, assignment: resolveAssignment(budget, zuordnung) }
          : themes;
      return (geladen = {
        budget,
        themes: merged,
        events: ev.events ?? [],
        labels,
        context,
        einleitungen,
        glossar,
        aggregatoren,
        zwischenstand: zwischenstand.staende ?? [],
        // Beschlossen ist nur das Jahr selbst, der Finanzplan danach dient der Recherche.
        finanzplan: (budget.meta.entwurf ? entwurf?.finanzplan : finanzplan) ?? undefined,
        // Der Wortlaut der Erläuterungen gehört zum jüngsten Jahr, Entwurf oder
        // Beschluss, und nur in die Ratsversion. Zu einem älteren Jahr bleiben
        // nur die Suchwörter; die beschreiben die Stelle selbst und gelten über
        // das Jahr hinaus.
        erlaeuterungen: erlaeuterungen
          ? !buerger && erlaeuterungen.jahr === Math.max(...budget.meta.years)
            ? erlaeuterungen
            : nurSuchwoerter(erlaeuterungen)
          : undefined,
      });
    });
  }
  return cache;
}

/** Label for a 3-digit Unterabschnitt group, falling back to Abschnitt name. */
export function groupLabel(labels: Labels, glz: string): string {
  return (
    labels.unterabschnitt?.[glz.slice(0, 3)] ??
    labels.abschnitt?.[glz.slice(0, 2)] ??
    glz.slice(0, 3)
  );
}

export function abschnittName(labels: Labels, ab: string): string {
  return labels.abschnitt?.[ab] ?? ab;
}

export function useData() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let alive = true;
    loadData().then(
      (d) => alive && setData(d),
      (e) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, []);
  return { data, error };
}

// ── Selectors ───────────────────────────────────────────────────────────────

/** Best available value for a fact: Ansatz preferred, else Ergebnis. */
export function value(f: Fact): number {
  return f.ansatz ?? f.ergebnis ?? 0;
}

/**
 * Newest decided year — what the app opens on. A draft year comes after it
 * and is there to be chosen, not shown by default.
 */
export function latestYear(b: Budget): number {
  const entwurf = b.meta.entwurf?.jahr;
  return Math.max(...b.meta.years.filter((y) => y !== entwurf));
}

/** Jahre ohne Jahresabschluss: kein endgültiges Ergebnis, nur der Plan. Das laufende und ein schon beschlossenes kommendes. */
export function jahreOhneAbschluss(b: Budget): number[] {
  const { factsByYear } = getIndex(b);
  return b.meta.years.filter((y) => !(factsByYear.get(y) ?? []).some((f) => f.ergebnis != null && !f.provisional));
}

/** Beschlossene Jahre, deren Genehmigung noch aussteht (etl/beschluesse.yaml). */
export function ungenehmigt(b: Budget): { jahr: number; beschlossen: string }[] {
  return Object.entries(b.meta.beschluss ?? {})
    .filter(([, v]) => !v.genehmigt)
    .map(([j, v]) => ({ jahr: Number(j), beschlossen: v.beschlossen }));
}

const aufzaehlen = (xs: number[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} und ${xs.at(-1)}` : String(xs[0]));

/** „2026 und 2027“: die Jahre, für die es nur den beschlossenen Plan gibt, ohne Entwurf. */
export function nurPlanJahre(b: Budget): string {
  return aufzaehlen(jahreOhneAbschluss(b).filter((y) => y !== b.meta.entwurf?.jahr));
}

/**
 * Der Satz unter den Zeitreihen, welche Jahre noch kein Ergebnis haben, und
 * welches davon noch nicht genehmigt ist. Unabhängig vom gewählten Jahr: 2025
 * ist abgerechnet, auch wenn jemand es gerade ansieht. Die Bürgerversion nennt
 * die fehlende Genehmigung nur am Regler, in der Fußzeile und in der Methodik,
 * nicht unter jeder Grafik.
 */
export function nurPlanSatz(b: Budget): string {
  const e = b.meta.entwurf?.jahr;
  const offen = buerger ? [] : ungenehmigt(b).map((u) => u.jahr);
  return (
    `Für ${nurPlanJahre(b)} nur der Plan${e != null ? `, für ${e} der Entwurf` : ""}.` +
    (offen.length ? ` ${aufzaehlen(offen)} ${offen.length > 1 ? "sind" : "ist"} beschlossen, aber noch nicht genehmigt.` : "")
  );
}

// ── Indexes ─────────────────────────────────────────────────────────────────
// Selectors are called per render; a full scan over all facts each time adds up.
// Indexes are built once per Budget object and cached via WeakMap.

interface BudgetIndex {
  factsByYear: Map<number, Fact[]>;
  factsByHhst: Map<string, Fact[]>;
  postenByGlz: Map<string, Posten[]>;
}

const indexCache = new WeakMap<Budget, BudgetIndex>();

function getIndex(b: Budget): BudgetIndex {
  let idx = indexCache.get(b);
  if (!idx) {
    const factsByYear = new Map<number, Fact[]>();
    const factsByHhst = new Map<string, Fact[]>();
    for (const f of b.facts) {
      let byYear = factsByYear.get(f.year);
      if (!byYear) factsByYear.set(f.year, (byYear = []));
      byYear.push(f);
      let byHhst = factsByHhst.get(f.hhst_id);
      if (!byHhst) factsByHhst.set(f.hhst_id, (byHhst = []));
      byHhst.push(f);
    }
    const postenByGlz = new Map<string, Posten[]>();
    for (const p of Object.values(b.posten)) {
      let list = postenByGlz.get(p.glz);
      if (!list) postenByGlz.set(p.glz, (list = []));
      list.push(p);
    }
    idx = { factsByYear, factsByHhst, postenByGlz };
    indexCache.set(b, idx);
  }
  return idx;
}

const EMPTY_FACTS: readonly Fact[] = [];
const EMPTY_POSTEN: readonly Posten[] = [];

/** All facts of one year. */
export function factsOfYear(b: Budget, year: number): readonly Fact[] {
  return getIndex(b).factsByYear.get(year) ?? EMPTY_FACTS;
}

/** All facts of one Posten (Haushaltsstelle). */
export function factsOfHhst(b: Budget, hhst: string): readonly Fact[] {
  return getIndex(b).factsByHhst.get(hhst) ?? EMPTY_FACTS;
}

/** All Posten of one Gliederung (Einrichtung). */
export function postenOfGlz(b: Budget, glz: string): readonly Posten[] {
  return getIndex(b).postenByGlz.get(glz) ?? EMPTY_POSTEN;
}
