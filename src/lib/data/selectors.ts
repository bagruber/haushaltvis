import type { Budget, Data, Fact, Posten, EA, Haushalt, ThemeTag, BudgetEvent, EventScope, Context, Zwischenstand } from "./types";
import type { Icon } from "@phosphor-icons/react";
import { TrayArrowDown } from "@phosphor-icons/react";
import { einzelplanKategorie } from "../kategorien";
import { COLOR, ICON, ORDER } from "../kostenblock";
import { SEITEN } from "../seiten";
import { VERWEISE } from "../suchverweise";
import { incomeCategory, isInternal } from "../kameral.mjs";
import { kennung } from "../kennung.mjs";
import { EINNAHMEART_COLOR } from "../marke.mjs";
import { abschnittName, groupLabel, factsOfYear, factsOfHhst, postenOfGlz } from "./core";
import { shades, GOLD_BASE, ZUSCHUSS_RED, EINZELPLAN_COLORS } from "../colors";
import { MONATE } from "../format";


export interface TreeNode {
  name: string;
  value: number;
  /** theme id, only set on top-level nodes (used for navigation) */
  id?: string;
  itemStyle?: { color: string };
  children?: TreeNode[];
}

/**
 * Expense hierarchy Theme → Abschnitt, as a true partition: each Posten counts
 * to its PRIMARY theme only (first tag), so the proportions are honest and don't
 * double-count multi-tagged Posten. Children are shades of the theme colour.
 * Shared by treemap/sunburst/circles.
 */
export function expenseTreemap(data: Data, year: number, haushalt?: Haushalt): TreeNode[] {
  const { budget, themes } = data;
  // theme -> abschnitt -> amount
  const acc = new Map<string, Map<string, number>>();
  for (const f of factsOfYear(budget, year)) {
    if (f.ansatz == null) continue;
    const p = budget.posten[f.hhst_id];
    if (!p || p.ea !== "A") continue;
    if (haushalt && p.haushalt !== haushalt) continue;
    const theme = themes.assignment[f.hhst_id]?.[0]?.theme;
    if (!theme) continue;
    const ab = p.glz.slice(0, 2);
    if (!acc.has(theme)) acc.set(theme, new Map());
    const inner = acc.get(theme)!;
    inner.set(ab, (inner.get(ab) ?? 0) + f.ansatz);
  }
  const nodes: TreeNode[] = [];
  for (const [theme, inner] of acc) {
    const def = themes.themes[theme];
    const color = def?.color ?? "#999";
    const sorted = [...inner.entries()]
      .map(([ab, v]) => ({ name: abschnittName(data.labels, ab), value: Math.round(v) }))
      .filter((c) => c.value > 0)
      .sort((a, b) => b.value - a.value);
    // Child shades are all offset from the base (never identical to the parent):
    // build n+1 shades starting lighter than the base and drop the base itself.
    const childShades = shades(color, sorted.length + 1, 0.14, 0.6).slice(1);
    const children: TreeNode[] = sorted.map((c, i) => ({
      ...c,
      id: theme, // leaves carry their theme id so a click can navigate
      itemStyle: { color: childShades[i] },
    }));
    const total = children.reduce((s, c) => s + c.value, 0);
    if (total <= 0) continue;
    nodes.push({
      name: def?.label ?? theme,
      id: theme,
      value: total,
      itemStyle: { color },
      children,
    });
  }
  return nodes.sort((a, b) => b.value - a.value);
}

export interface Totals {
  einnahmen: number;
  ausgaben: number;
}

/** Total Einnahmen / Ausgaben (Ansatz) for a year across both Haushalte. */
export function totals(b: Budget, year: number): Totals {
  let einnahmen = 0;
  let ausgaben = 0;
  for (const f of factsOfYear(b, year)) {
    if (f.ansatz == null) continue;
    const p = b.posten[f.hhst_id];
    if (!p) continue;
    if (p.ea === "E") einnahmen += f.ansatz;
    else ausgaben += f.ansatz;
  }
  return { einnahmen, ausgaben };
}

// ── Theme detail selectors ──────────────────────────────────────────────────

export interface YearSeries {
  years: number[];
  ansatz: (number | null)[];
  ergebnis: (number | null)[];
  /** years for which ergebnis is provisional Ist (e.g. 2024) */
  provisional: Set<number>;
  /** the draft year among `years`, if any: its Ansatz is not decided yet */
  entwurf?: number;
  /**
   * booked and paid up to the Stichtag, one entry per measured year, by year;
   * undefined where nothing is measured
   */
  zwischen?: Zwischen[];
}

/** Part of a year: what is booked (Soll) and paid (Ist) up to the Stichtag. */
export interface Zwischen {
  jahr: number;
  stichtag: string;
  soll: number;
  ist: number;
}

/**
 * One Stand per year, all on the same day of the year, so that the marks in a
 * time series compare like with like: the day most years share, on a tie the
 * later one. A later Stand of a single year (November next to two Octobers)
 * stays out of the series; the Gesamtliste shows it.
 */
export function vergleichsStaende(staende: readonly Zwischenstand[]): Zwischenstand[] {
  const jahre = new Map<string, Set<number>>();
  for (const z of staende) {
    const tag = z.stichtag.slice(5);
    if (!jahre.has(tag)) jahre.set(tag, new Set());
    jahre.get(tag)!.add(z.jahr);
  }
  let bester: string | null = null;
  for (const [tag, j] of jahre) {
    const b = bester == null ? 0 : jahre.get(bester)!.size;
    if (j.size > b || (j.size === b && tag > bester!)) bester = tag;
  }
  return staende.filter((z) => z.stichtag.slice(5) === bester);
}

/** The newest Stand of one year, or undefined. */
export function neuesterStand(staende: readonly Zwischenstand[], jahr: number): Zwischenstand | undefined {
  return staende.filter((z) => z.jahr === jahr).sort((a, b) => a.stichtag.localeCompare(b.stichtag)).at(-1);
}

// ── Neu und nicht mehr vorhanden ────────────────────────────────────────────

const vorhandenCache = new WeakMap<Data, Map<string, Set<number>>>();

/**
 * In welchen Jahren es eine Haushaltsstelle gibt: wo sie eine Zeile hat, im
 * Langexport, im Entwurf oder in einem Zwischenstand. Allein das Fehlen der
 * Zeile zählt; eine Stelle mit 0 € ist eine ganz normale Stelle. Der
 * Zwischenstand zählt mit, weil er jünger ist als der Langexport: Was dort
 * steht, gibt es im Jahr, so sieht es auch der Stellenvergleich der Kämmerei.
 */
export function vorhandenIn(data: Data): Map<string, Set<number>> {
  let m = vorhandenCache.get(data);
  if (!m) {
    m = new Map();
    const dazu = (h: string, j: number) => {
      let s = m!.get(h);
      if (!s) m!.set(h, (s = new Set()));
      s.add(j);
    };
    for (const f of data.budget.facts) dazu(f.hhst_id, f.year);
    for (const z of data.zwischenstand) for (const h in z.werte) dazu(h, z.jahr);
    vorhandenCache.set(data, m);
  }
  return m;
}

export type Wechsel = "neu" | "weg";

/**
 * Gegenüber dem Vorjahr: „neu“, wenn es die Stelle im Jahr gibt und im Vorjahr
 * nicht, „weg“ im umgekehrten Fall, sonst null. Im ersten Datenjahr gibt es
 * kein Vorjahr, also auch keinen Wechsel.
 */
export function wechsel(data: Data, hhst: string, jahr: number): Wechsel | null {
  if (!data.budget.meta.years.includes(jahr - 1)) return null;
  const j = vorhandenIn(data).get(hhst);
  const jetzt = !!j?.has(jahr);
  const vorher = !!j?.has(jahr - 1);
  return jetzt && !vorher ? "neu" : !jetzt && vorher ? "weg" : null;
}

/** Ob es die Stelle im Jahr gibt. */
export function vorhanden(data: Data, hhst: string, jahr: number): boolean {
  return !!vorhandenIn(data).get(hhst)?.has(jahr);
}

/** Dasselbe für eine Einrichtung: Es gibt sie, solange es eine ihrer Stellen gibt. */
export function einrichtungWechsel(data: Data, glz: string, jahr: number): Wechsel | null {
  if (!data.budget.meta.years.includes(jahr - 1)) return null;
  const ps = postenOfGlz(data.budget, glz);
  const jetzt = ps.some((p) => vorhanden(data, p.hhst_id, jahr));
  const vorher = ps.some((p) => vorhanden(data, p.hhst_id, jahr - 1));
  return jetzt && !vorher ? "neu" : !jetzt && vorher ? "weg" : null;
}

/** Die Einrichtungen eines Bereichs mit Ausgaben, die es im Vorjahr gab und im Jahr nicht mehr. */
export function weggefalleneEinrichtungen(data: Data, ab: string, jahr: number): { glz: string; label: string }[] {
  const glzs = new Set<string>();
  for (const p of Object.values(data.budget.posten)) if (p.ea === "A" && p.glz.slice(0, 2) === ab) glzs.add(p.glz);
  return [...glzs]
    .filter((g) => einrichtungWechsel(data, g, jahr) === "weg")
    .sort()
    .map((g) => ({ glz: g, label: (postenOfGlz(data.budget, g)[0]?.glz_text ?? g).replace(/\s+/g, " ").trim() }));
}

/**
 * Der Lebenslauf einer Stelle über alle Jahre: seit wann es sie gibt, wenn
 * nicht seit dem ersten Datenjahr, und seit wann nicht mehr, wenn sie im
 * jüngsten fehlt. Nach einer Lücke heißt der Anfang „wieder ab“.
 */
export function lebenslauf(data: Data, hhst: string): { neuAb?: number; wiederAb?: number; wegSeit?: number } {
  const jahre = [...(vorhandenIn(data).get(hhst) ?? [])].sort((a, b) => a - b);
  if (!jahre.length) return {};
  const alle = data.budget.meta.years;
  const out: { neuAb?: number; wiederAb?: number; wegSeit?: number } = {};
  let start = jahre.at(-1)!;
  while (jahre.includes(start - 1)) start--;
  if (start > alle[0]) out[start === jahre[0] ? "neuAb" : "wiederAb"] = start;
  if (jahre.at(-1)! < alle.at(-1)!) out.wegSeit = jahre.at(-1)! + 1;
  return out;
}

/**
 * Sum the Stichtag figures over the same Posten the series aggregates, so a
 * Bereich, an Einrichtung and a single Posten are counted by one rule.
 */
function zwischenOf(data: Data, pred: (p: Posten) => boolean): Zwischen[] | undefined {
  const out: Zwischen[] = [];
  for (const zs of vergleichsStaende(data.zwischenstand)) {
    let soll = 0;
    let ist = 0;
    let treffer = false;
    for (const hhst in zs.werte) {
      const p = data.budget.posten[hhst];
      if (!p || !pred(p)) continue;
      treffer = true;
      soll += zs.werte[hhst][0];
      ist += zs.werte[hhst][1];
    }
    if (treffer) out.push({ jahr: zs.jahr, stichtag: zs.stichtag, soll, ist });
  }
  return out.length ? out : undefined;
}

/**
 * Weighted Ansatz/Ergebnis per year for one theme, filtered by E/A.
 * Each Posten contributes amount × theme-weight, so no double-counting.
 */
export function themeYearSeries(
  data: Data,
  themeId: string,
  ea: EA,
  haushalt?: Haushalt,
): YearSeries {
  const { budget, themes } = data;
  const years = budget.meta.years;
  const aMap = new Map<number, number>();
  const eMap = new Map<number, number>();
  const provisional = new Set<number>();
  for (const f of budget.facts) {
    const p = budget.posten[f.hhst_id];
    if (!p || p.ea !== ea) continue;
    if (haushalt && p.haushalt !== haushalt) continue;
    const tag = themes.assignment[f.hhst_id]?.find((t) => t.theme === themeId);
    if (!tag) continue;
    if (f.ansatz != null) aMap.set(f.year, (aMap.get(f.year) ?? 0) + f.ansatz * tag.weight);
    if (f.ergebnis != null) {
      eMap.set(f.year, (eMap.get(f.year) ?? 0) + f.ergebnis * tag.weight);
      if (f.provisional) provisional.add(f.year);
    }
  }
  return {
    years,
    ansatz: years.map((y) => (aMap.has(y) ? Math.round(aMap.get(y)!) : null)),
    ergebnis: years.map((y) => (eMap.has(y) ? Math.round(eMap.get(y)!) : null)),
    provisional,
    entwurf: budget.meta.entwurf?.jahr,
  };
}

export interface TimeMode {
  perCapita?: boolean;
  real?: boolean;
}

export interface Preisstand {
  wert: number;
  /** wofür der Wert steht, wo er kein Jahresdurchschnitt ist: „Januar bis Oktober“, „Oktober 2026“ */
  monate?: string;
  /** ein Jahr ohne eigenen Monat, das mit dem jüngsten Monat davor rechnet */
  ersatz?: boolean;
}

/**
 * Preisniveau eines Jahres für die inflationsbereinigte Ansicht: der
 * Jahresdurchschnitt. Fehlt der, im laufenden Jahr (dem des jüngsten Monats)
 * das Mittel seiner Monate bisher, denn auch das Ist sammelt sich über diese
 * Monate an. Im Jahr danach, dem Entwurf, der jüngste Monat: Preise wie heute.
 */
export function preisstand(ctx: Context, jahr: number): Preisstand | null {
  const amtlich = ctx.cpi?.[String(jahr)];
  if (amtlich) return { wert: amtlich };
  const vpi = ctx.vpi_monat ?? {};
  const letzter = Object.keys(vpi).sort().at(-1);
  if (!letzter) return null;
  const name = (k: string) => MONATE[Number(k.slice(5)) - 1];
  const laufend = Number(letzter.slice(0, 4));
  if (jahr === laufend) {
    const eigene = Object.keys(vpi).filter((k) => k.startsWith(`${jahr}-`)).sort();
    const wert = eigene.reduce((s, k) => s + vpi[k], 0) / eigene.length;
    return { wert, monate: eigene.length === 1 ? name(eigene[0]) : `${name(eigene[0])} bis ${name(letzter)}` };
  }
  if (jahr === laufend + 1) return { wert: vpi[letzter], monate: `${name(letzter)} ${laufend}`, ersatz: true };
  return null;
}

/**
 * The year whose prices a real view is expressed in: the requested one, or,
 * for a draft year that only borrows the newest month, the year before it.
 */
export function preisBasis(ctx: Context, jahr: number): number {
  const p = preisstand(ctx, jahr);
  if (p) return p.ersatz ? jahr - 1 : jahr;
  const jahre = Object.keys(ctx.cpi ?? {}).map(Number).filter((j) => j <= jahr);
  return jahre.length ? Math.max(...jahre) : jahr;
}

/** „in Preisen von 2026 (Januar bis Oktober)“, dazu, womit das Entwurfsjahr rechnet. */
export function preisText(ctx: Context, jahr: number, entwurf?: number): string {
  const b = preisBasis(ctx, jahr);
  const p = preisstand(ctx, b);
  const e = entwurf != null ? preisstand(ctx, entwurf) : null;
  return `in Preisen von ${b}` + (p?.monate ? ` (${p.monate})` : "") + (e?.ersatz ? `, ${entwurf} zu Preisen vom ${e.monate}` : "");
}

/**
 * Re-express a YearSeries in real terms (deflated to `preisBasis(baseYear)` € via CPI)
 * and/or per inhabitant. Missing context for a year yields null (gap).
 */
export function adjustSeries(
  series: YearSeries,
  ctx: Context,
  mode: TimeMode,
  baseYear: number,
): YearSeries {
  const cpiBase = preisstand(ctx, preisBasis(ctx, baseYear))?.wert;
  const adj = (v: number | null, year: number): number | null => {
    if (v == null) return null;
    let x = v;
    if (mode.real && cpiBase) {
      const c = preisstand(ctx, year)?.wert;
      if (!c) return null;
      x = (x * cpiBase) / c;
    }
    if (mode.perCapita) {
      const pop = ctx.population?.[String(year)];
      if (!pop) return null;
      x = x / pop;
    }
    return x;
  };
  // Die Marken des Zwischenstands tragen die Faktoren ihres eigenen Jahres.
  // Fehlt für dieses Jahr Einwohnerzahl oder VPI, fallen sie in dieser Ansicht
  // weg, statt falsch skaliert dazustehen.
  const zwischen = (series.zwischen ?? []).flatMap((z) => {
    const soll = adj(z.soll, z.jahr);
    const ist = adj(z.ist, z.jahr);
    return soll != null && ist != null ? [{ ...z, soll, ist }] : [];
  });
  return {
    years: series.years,
    ansatz: series.years.map((y, i) => adj(series.ansatz[i], y)),
    ergebnis: series.years.map((y, i) => adj(series.ergebnis[i], y)),
    provisional: series.provisional,
    entwurf: series.entwurf,
    zwischen: zwischen.length ? zwischen : undefined,
  };
}

/**
 * Whole-budget Ansatz/Ergebnis per year — purely kameral, no theme assignment.
 * Interne Verrechnungen are excluded so the totals don't double-count.
 */
export function budgetYearSeries(data: Data, ea: EA, haushalt?: Haushalt): YearSeries {
  const { budget } = data;
  const years = budget.meta.years;
  const aMap = new Map<number, number>();
  const eMap = new Map<number, number>();
  const provisional = new Set<number>();
  for (const f of budget.facts) {
    const p = budget.posten[f.hhst_id];
    if (!p || p.ea !== ea || isInternal(p)) continue;
    if (haushalt && p.haushalt !== haushalt) continue;
    if (f.ansatz != null) aMap.set(f.year, (aMap.get(f.year) ?? 0) + f.ansatz);
    if (f.ergebnis != null) {
      eMap.set(f.year, (eMap.get(f.year) ?? 0) + f.ergebnis);
      if (f.provisional) provisional.add(f.year);
    }
  }
  return {
    years,
    ansatz: years.map((y) => (aMap.has(y) ? Math.round(aMap.get(y)!) : null)),
    ergebnis: years.map((y) => (eMap.has(y) ? Math.round(eMap.get(y)!) : null)),
    provisional,
    entwurf: budget.meta.entwurf?.jahr,
  };
}

/**
 * Das Haushaltsvolumen eines Jahres, wie es in der Haushaltssatzung steht: alle
 * Ansätze eines Haushalts, auch die internen. Einnahmen und Ausgaben sind in
 * jedem der beiden Haushalte gleich hoch, deshalb genügt eine Seite. Die
 * Auswertungen rechnen sonst ohne Internes (budgetYearSeries); diese Zahl ist
 * die, die im Beschluss und in der Zeitung steht.
 */
export function haushaltsvolumen(data: Data, year: number): Record<Haushalt, number> {
  const out = { verwaltung: 0, vermoegen: 0 } as Record<Haushalt, number>;
  for (const f of factsOfYear(data.budget, year)) {
    const p = data.budget.posten[f.hhst_id];
    if (p?.ea === "A" && f.ansatz != null) out[p.haushalt] += f.ansatz;
  }
  return out;
}

/**
 * Was im Haushaltsvolumen steckt und in den Auswertungen fehlt, nach Art, auf
 * der Ausgabenseite. Die Summe ist der Abstand zwischen dem Volumen und den
 * Ausgaben ohne Internes; die Startseite nennt sie in der Fußnote zu den
 * Kennzahlen, damit die Zahl aus der Satzung und die Zahl der Diagramme
 * nebeneinander nachvollziehbar bleiben.
 */
export function interneBuchungen(data: Data, year: number) {
  const out = { verrechnung: 0, zufuehrung: 0, ruecklagen: 0, sonstige: 0 };
  for (const f of factsOfYear(data.budget, year)) {
    const p = data.budget.posten[f.hhst_id];
    if (!p || p.ea !== "A" || f.ansatz == null || !isInternal(p)) continue;
    const t = `${p.grz_text ?? ""} ${p.kontotext ?? ""}`.toLowerCase();
    // Reihenfolge zählt. „Zuführung zum Verwaltungshaushalt (ohne
    // Sonderrücklagen)“ ist eine Verschiebung zwischen den Haushalten, obwohl
    // das Wort Rücklage darin steht; „Zuführung an Rücklagen“ ist eine Rücklage.
    const art = t.includes("zuführung") && /verwaltungs|vermögens/.test(t)
      ? "zufuehrung"
      : /rücklage|deckungsreserve/.test(t)
        ? "ruecklagen"
        : /^(169|679)/.test(p.grz) || t.includes("innere verrechnung")
          ? "verrechnung"
          : "sonstige";
    out[art] += f.ansatz;
  }
  return out;
}

/** Ausgaben minus Einnahmen — the share the general budget has to carry. */
export function netSeries(ausgaben: YearSeries, einnahmen: YearSeries): YearSeries {
  const sub = (a: (number | null)[], e: (number | null)[]) =>
    ausgaben.years.map((_, i) => (a[i] == null && e[i] == null ? null : (a[i] ?? 0) - (e[i] ?? 0)));
  return {
    years: ausgaben.years,
    ansatz: sub(ausgaben.ansatz, einnahmen.ansatz),
    ergebnis: sub(ausgaben.ergebnis, einnahmen.ergebnis),
    provisional: ausgaben.provisional,
    entwurf: ausgaben.entwurf,
  };
}

export interface NamedAmount {
  key: string;
  label: string;
  value: number;
}

/** Whether a theme has meaningful Einnahmen (to decide if the E/A toggle matters). */
export function themeHasEinnahmen(data: Data, themeId: string, year: number): boolean {
  return breakdownByAbschnitt(data, themeId, "E", year).reduce((s, x) => s + x.value, 0) > 0;
}

/** Weighted amounts per Abschnitt for a theme (one year, given E/A), sorted desc. */
export function breakdownByAbschnitt(
  data: Data,
  themeId: string,
  ea: EA,
  year: number,
): NamedAmount[] {
  const { budget, themes } = data;
  const acc = new Map<string, number>();
  for (const f of factsOfYear(budget, year)) {
    if (f.ansatz == null) continue;
    const p = budget.posten[f.hhst_id];
    if (!p || p.ea !== ea) continue;
    const tag = themes.assignment[f.hhst_id]?.find((t) => t.theme === themeId);
    if (!tag) continue;
    const ab = p.glz.slice(0, 2);
    acc.set(ab, (acc.get(ab) ?? 0) + f.ansatz * tag.weight);
  }
  return [...acc.entries()]
    .map(([ab, v]) => ({ key: ab, label: abschnittName(data.labels, ab), value: Math.round(v) }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);
}

/** Top individual Posten for a theme (one year, given E/A) — drives the explanation text. */
export function topPosten(
  data: Data,
  themeId: string,
  ea: EA,
  year: number,
  limit = 8,
  haushalt?: Haushalt,
): NamedAmount[] {
  const { budget, themes } = data;
  const out: NamedAmount[] = [];
  for (const f of factsOfYear(budget, year)) {
    if (f.ansatz == null) continue;
    const p = budget.posten[f.hhst_id];
    if (!p || p.ea !== ea) continue;
    if (haushalt && p.haushalt !== haushalt) continue;
    const tag = themes.assignment[f.hhst_id]?.find((t) => t.theme === themeId);
    if (!tag) continue;
    const label = [p.grz_text, p.kontotext].filter(Boolean).join(" - ") || p.hhst_id;
    const context = p.glz_text ? ` (${p.glz_text.replace(/\s+/g, " ").trim()})` : "";
    out.push({ key: f.hhst_id, label: label + context, value: Math.round(f.ansatz * tag.weight) });
  }
  return out.sort((a, b) => b.value - a.value).slice(0, limit);
}

// ── Sankey: income sources → Haushalt → expense themes ──────────────────────


// Die beiden Regeln stehen in lib/kameral.mjs, weil das Kartenskript
// (scripts/karten.mjs) sie unter Node braucht.
export { incomeCategory, isInternal };

/** Einnahmen grouped into laien-friendly sources (E side, one year). */
export function incomeSources(
  data: Data,
  year: number,
  hideInternal = true,
  haushalt?: Haushalt,
): NamedAmount[] {
  const acc = new Map<string, number>();
  for (const f of factsOfYear(data.budget, year)) {
    if (f.ansatz == null) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || p.ea !== "E") continue;
    if (haushalt && p.haushalt !== haushalt) continue;
    if (hideInternal && isInternal(p)) continue;
    const src = incomeCategory(p);
    acc.set(src, (acc.get(src) ?? 0) + f.ansatz);
  }
  return [...acc.entries()]
    .map(([key, value]) => ({ key, label: key, value: Math.round(value) }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);
}

/** Weighted Ausgaben per theme (A side, one year). */
export function expenseThemes(
  data: Data,
  year: number,
  hideInternal = true,
  haushalt?: Haushalt,
): NamedAmount[] {
  const acc = new Map<string, number>();
  for (const f of factsOfYear(data.budget, year)) {
    if (f.ansatz == null) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || p.ea !== "A") continue;
    if (haushalt && p.haushalt !== haushalt) continue;
    if (hideInternal && isInternal(p)) continue;
    for (const { theme, weight } of data.themes.assignment[f.hhst_id] ?? []) {
      acc.set(theme, (acc.get(theme) ?? 0) + f.ansatz * weight);
    }
  }
  return [...acc.entries()]
    .map(([key, value]) => ({ key, label: data.themes.themes[key]?.label ?? key, value: Math.round(value) }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);
}

export function eventsFor(data: Data, scope: EventScope, id: string): BudgetEvent[] {
  return data.events
    .filter((e) => e.scope === scope && e.id === id)
    .sort((a, b) => a.year - b.year);
}

// ── Posten (Haushaltsstelle) selectors ──────────────────────────────────────

/** Ansatz/Ergebnis per year for a single Posten (Haushaltsstelle). */
export function postenSeries(data: Data, hhst: string): YearSeries {
  const years = data.budget.meta.years;
  const zwischen = zwischenOf(data, (p) => p.hhst_id === hhst);
  const a = new Map<number, number>();
  const e = new Map<number, number>();
  const provisional = new Set<number>();
  for (const f of factsOfHhst(data.budget, hhst)) {
    if (f.ansatz != null) a.set(f.year, f.ansatz);
    if (f.ergebnis != null) {
      e.set(f.year, f.ergebnis);
      if (f.provisional) provisional.add(f.year);
    }
  }
  return {
    years,
    ansatz: years.map((y) => (a.has(y) ? a.get(y)! : null)),
    ergebnis: years.map((y) => (e.has(y) ? e.get(y)! : null)),
    provisional,
    entwurf: data.budget.meta.entwurf?.jahr,
    zwischen,
  };
}

export interface Crumb {
  aufgabenbereich: string;
  bereich: string;
  untergruppe: string;
  einrichtung: string;
}

/** Human-readable path (Aufgabenbereich → Bereich → Einrichtung) for a Posten. */
export function postenCrumb(data: Data, p: Posten): Crumb {
  return {
    aufgabenbereich: `Einzelplan ${p.einzelplan} - ${p.einzelplan_name}`,
    bereich: abschnittName(data.labels, p.glz.slice(0, 2)),
    untergruppe: groupLabel(data.labels, p.glz),
    einrichtung: (p.glz_text ?? p.glz).replace(/\s+/g, " ").trim(),
  };
}

export interface Mover {
  hhst_id: string;
  label: string;
  context: string;
  from: number;
  to: number;
  delta: number;
}

/**
 * Biggest year-over-year Ansatz changes per Posten (highlights "Das fällt auf").
 * Internal/technical lines are excluded.
 *
 * Nur Posten, die es in beiden Jahren gibt: Ein neuer oder weggefallener Posten
 * ändert sich um seinen ganzen Betrag und stünde immer oben, ohne etwas zu
 * sagen. Umsatzsteuer und Vorsteuer laufen durch den Haushalt nur hindurch,
 * Einnahme und Ausgabe ändern sich dort im Gleichschritt.
 */
export function topMovers(data: Data, fromYear: number, toYear: number, limit = 8, haushalt?: Haushalt): Mover[] {
  const prev = new Map<string, number>();
  const cur = new Map<string, number>();
  for (const f of factsOfYear(data.budget, fromYear)) if (f.ansatz != null) prev.set(f.hhst_id, f.ansatz);
  for (const f of factsOfYear(data.budget, toYear)) if (f.ansatz != null) cur.set(f.hhst_id, f.ansatz);
  const out: Mover[] = [];
  for (const id of new Set([...prev.keys(), ...cur.keys()])) {
    const p = data.budget.posten[id];
    if (!p || isInternal(p)) continue;
    if (haushalt && p.haushalt !== haushalt) continue;
    if (/umsatzst|vorsteuer/i.test(p.grz_text ?? "")) continue;
    const a = prev.get(id) ?? 0;
    const c = cur.get(id) ?? 0;
    if (a <= 0 || c <= 0) continue;
    const delta = c - a;
    if (Math.abs(delta) < 50000) continue;
    out.push({
      hhst_id: id,
      label: (p.grz_text ?? id).replace(/\s+/g, " ").trim(),
      context: (p.glz_text ?? "").replace(/\s+/g, " ").trim(),
      from: a,
      to: c,
      delta,
    });
  }
  return out.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta)).slice(0, limit);
}

// ── Einrichtung (Gliederung) selectors ──────────────────────────────────────

/** All Posten (Haushaltsstellen) belonging to one Gliederung (Einrichtung). */
export function einrichtungPosten(data: Data, glz: string): Posten[] {
  return [...postenOfGlz(data.budget, glz)]
    .sort((a, b) => (a.ea === b.ea ? a.grz.localeCompare(b.grz) : a.ea === "A" ? -1 : 1));
}

/** Aggregated Ansatz/Ergebnis per year for one Einrichtung, filtered by E/A and Haushalt. */
export function einrichtungSeries(data: Data, glz: string, ea: EA, haushalt?: Haushalt): YearSeries {
  return aggSeries(data, (p) => p.glz === glz && p.ea === ea && (!haushalt || p.haushalt === haushalt));
}

/** Aggregated Ansatz/Ergebnis per year for one Bereich (2-digit Abschnitt). */
export function bereichSeries(data: Data, ab: string, ea: EA, haushalt?: Haushalt): YearSeries {
  return aggSeries(data, (p) => p.glz.slice(0, 2) === ab && p.ea === ea && (!haushalt || p.haushalt === haushalt));
}

/** Shared aggregation: sum Ansatz/Ergebnis per year over Posten matching `pred`. */
function aggSeries(data: Data, pred: (p: Posten) => boolean): YearSeries {
  const years = data.budget.meta.years;
  const a = new Map<number, number>();
  const e = new Map<number, number>();
  const provisional = new Set<number>();
  for (const f of data.budget.facts) {
    const p = data.budget.posten[f.hhst_id];
    if (!p || !pred(p)) continue;
    if (f.ansatz != null) a.set(f.year, (a.get(f.year) ?? 0) + f.ansatz);
    if (f.ergebnis != null) {
      e.set(f.year, (e.get(f.year) ?? 0) + f.ergebnis);
      if (f.provisional) provisional.add(f.year);
    }
  }
  return {
    years,
    ansatz: years.map((y) => (a.has(y) ? Math.round(a.get(y)!) : null)),
    ergebnis: years.map((y) => (e.has(y) ? Math.round(e.get(y)!) : null)),
    provisional,
    entwurf: data.budget.meta.entwurf?.jahr,
    zwischen: zwischenOf(data, pred),
  };
}

export interface EinrichtungInfo {
  glz: string;
  label: string;
  crumb: Crumb;
  themes: ThemeTag[];
  hasVermoegen: boolean;
}

/** Identity (label, breadcrumb, themes) for an Einrichtung, or null if unknown. */
export function einrichtungInfo(data: Data, glz: string): EinrichtungInfo | null {
  const posten = einrichtungPosten(data, glz);
  if (!posten.length) return null;
  const rep = posten.find((p) => p.glz_text) ?? posten[0];
  return {
    glz,
    label: (rep.glz_text ?? glz).replace(/\s+/g, " ").trim(),
    crumb: postenCrumb(data, rep),
    themes: data.themes.assignment[posten[0].hhst_id] ?? [],
    hasVermoegen: posten.some((p) => p.haushalt === "vermoegen"),
  };
}

// ── Theme-scoped Sankey (Verwaltungshaushalt) ───────────────────────────────

export interface SankeyNode {
  name: string;
  itemStyle?: { color: string };
  depth?: number;
  label?: { position?: "left" | "right" | "top" | "bottom" | "inside" };
}
export interface SankeyLink {
  source: string;
  target: string;
  value: number;
}
export interface SankeyData {
  nodes: SankeyNode[];
  links: SankeyLink[];
  income: number;
  zuschuss: number;
  total: number;
  /** node name → navigation target (Einrichtung-Gliederung), for click-through */
  nav: Record<string, string>;
}

const ZUSCHUSS = "Zuschuss aus allg. Haushalt";
const MAX_LEAVES = 7; // per Bereich, before collapsing the tail into "Weitere"

/**
 * Node collector shared by the Sankey builders: ECharts identifies nodes by
 * name, so duplicate display names get invisibly padded to stay unique.
 */
function sankeyNodeSet() {
  const nodes: SankeyNode[] = [];
  const used = new Set<string>();
  const add = (name: string, color: string, depth: number, labelPos?: "left" | "right"): string => {
    let n = name;
    while (used.has(n)) n += " ";
    used.add(n);
    nodes.push({ name: n, itemStyle: { color }, depth, ...(labelPos ? { label: { position: labelPos } } : {}) });
    return n;
  };
  return { nodes, add };
}

/**
 * Verwaltungshaushalt money flow for one theme, one year:
 *   [income sources + Zuschuss] → [theme hub] → [Bereich] → [Einrichtung].
 * Income can't be attributed to individual Posten, so it pools at the hub; the
 * gap between earmarked income and expense is shown as "Zuschuss aus allg. Haushalt".
 * Expenses group by 2-digit Bereich (Abschnitt, well-labelled) with their
 * Einrichtungen (Gliederungen) as leaves — every branch reaches the leaf column,
 * so single-item Bereiche pull through and bands don't cross.
 */
export function themeSankey(data: Data, themeId: string, year: number): SankeyData {
  const { budget, themes, labels } = data;
  const def = themes.themes[themeId];
  const hub = def?.label ?? themeId;

  const income = new Map<string, number>();
  // 2-digit Bereich -> { total, leaves: glz -> {label, value} }
  const bereiche = new Map<string, { total: number; leaves: Map<string, { label: string; value: number }> }>();
  let totalEx = 0;

  for (const f of factsOfYear(budget, year)) {
    if (f.ansatz == null) continue;
    const p = budget.posten[f.hhst_id];
    if (!p || p.haushalt !== "verwaltung") continue;
    const tag = themes.assignment[f.hhst_id]?.find((t) => t.theme === themeId);
    if (!tag) continue;
    const amt = f.ansatz * tag.weight;
    if (p.ea === "E") {
      if (isInternal(p)) continue;
      const src = incomeCategory(p);
      income.set(src, (income.get(src) ?? 0) + amt);
    } else {
      const ab = p.glz.slice(0, 2);
      const b = bereiche.get(ab) ?? { total: 0, leaves: new Map() };
      b.total += amt;
      const label = (p.glz_text ?? p.glz).replace(/\s+/g, " ").trim();
      const leaf = b.leaves.get(p.glz) ?? { label, value: 0 };
      leaf.value += amt;
      b.leaves.set(p.glz, leaf);
      bereiche.set(ab, b);
      totalEx += amt;
    }
  }

  // Bereich labels, disambiguating any that collide (e.g. 21 & 22 both "Schulen")
  const abs = [...bereiche.keys()];
  const rawLabel = new Map(abs.map((ab) => [ab, abschnittName(labels, ab)]));
  const labelCount = new Map<string, number>();
  for (const l of rawLabel.values()) labelCount.set(l, (labelCount.get(l) ?? 0) + 1);
  const bereichName = new Map(
    abs.map((ab) => {
      const l = rawLabel.get(ab)!;
      return [ab, (labelCount.get(l) ?? 0) > 1 ? `${l} (${ab})` : l];
    }),
  );

  const totalIn = [...income.values()].reduce((s, v) => s + v, 0);
  const zuschuss = Math.max(0, totalEx - totalIn);

  const { nodes, add: addNode } = sankeyNodeSet();
  const links: SankeyLink[] = [];
  const nav: Record<string, string> = {};
  const themeColor = def?.color ?? "#999";

  // Income and Zuschuss share the left column (depth 0) so the red cross-subsidy
  // band doesn't cross the income column; it's set apart by colour + top position.
  const incomeEntries = [...income.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const goldShades = shades(GOLD_BASE, incomeEntries.length);
  if (zuschuss > 0) {
    links.push({ source: addNode(ZUSCHUSS, ZUSCHUSS_RED, 0), target: hub, value: Math.round(zuschuss) });
  }
  incomeEntries.forEach(([src, v], i) => {
    links.push({ source: addNode(src, goldShades[i], 0), target: hub, value: Math.round(v) });
  });
  addNode(hub, themeColor, 1);

  // hub → Bereich (depth 2) → Einrichtung (depth 3). Each Bereich a shade of the
  // theme colour; its Einrichtungen are lighter tints and link to their detail page.
  const bereichEntries = [...bereiche.entries()].sort((a, b) => b[1].total - a[1].total);
  const bereichShades = shades(themeColor, bereichEntries.length);
  bereichEntries.forEach(([ab, b], bi) => {
    const bColor = bereichShades[bi];
    const bName = addNode(bereichName.get(ab)!, bColor, 2);
    links.push({ source: hub, target: bName, value: Math.round(b.total) });

    const sorted = [...b.leaves.entries()].sort((a, c) => c[1].value - a[1].value);
    const head = sorted.slice(0, MAX_LEAVES);
    const tail = sorted.slice(MAX_LEAVES);
    const leafShades = shades(bColor, head.length + (tail.length ? 1 : 0), 0.1, 0.55);
    head.forEach(([glz, leaf], li) => {
      if (leaf.value <= 0) return;
      const lName = addNode(leaf.label, leafShades[li], 3);
      nav[lName] = glz;
      links.push({ source: bName, target: lName, value: Math.round(leaf.value) });
    });
    const rest = tail.reduce((s, [, l]) => s + l.value, 0);
    if (rest > 0) {
      links.push({
        source: bName,
        target: addNode(`Weitere (${tail.length})`, leafShades[head.length], 3),
        value: Math.round(rest),
      });
    }
  });

  return { nodes, links, income: totalIn, zuschuss, total: totalEx, nav };
}

// ── Net investments (Vermögenshaushalt) ─────────────────────────────────────

export interface Investment {
  glz: string;
  label: string;
  invest: number; // gross expense (HG 9)
  foerderung: number; // earmarked income (HG 3)
  netto: number;
}

function isFinancing(p: Posten): boolean {
  const t = `${p.grz_text ?? ""}`.toLowerCase();
  return (
    p.glz.startsWith("91") ||
    p.glz.startsWith("96") ||
    t.includes("kredit") ||
    t.includes("tilgung") ||
    t.includes("schuldendienst")
  );
}

/**
 * Per-investment net cost for one theme/year: gross expense (HG 9) minus the
 * earmarked funding booked at the same Gliederung (HG 3). Financing/transfer
 * bookings are excluded.
 */
export function investmentNet(data: Data, themeId: string, year: number, limit = 12): Investment[] {
  const { budget, themes } = data;
  const invest = new Map<string, number>();
  const foerder = new Map<string, number>();
  const label = new Map<string, string>();

  for (const f of factsOfYear(budget, year)) {
    if (f.ansatz == null) continue;
    const p = budget.posten[f.hhst_id];
    if (!p || p.haushalt !== "vermoegen") continue;
    if (isInternal(p) || isFinancing(p)) continue;
    const tag = themes.assignment[f.hhst_id]?.find((t) => t.theme === themeId);
    if (!tag) continue;
    const amt = f.ansatz * tag.weight;
    if (p.grz[0] === "9") invest.set(p.glz, (invest.get(p.glz) ?? 0) + amt);
    else if (p.grz[0] === "3") foerder.set(p.glz, (foerder.get(p.glz) ?? 0) + amt);
    if (p.glz_text && !label.has(p.glz)) label.set(p.glz, p.glz_text.replace(/\s+/g, " ").trim());
  }

  return [...invest.entries()]
    .map(([glz, a]) => {
      const f = foerder.get(glz) ?? 0;
      return {
        glz,
        label: label.get(glz) ?? glz,
        invest: Math.round(a),
        foerderung: Math.round(f),
        netto: Math.round(a - f),
      };
    })
    .filter((x) => x.invest > 0)
    .sort((a, b) => b.invest - a.invest)
    .slice(0, limit);
}

// ── Kameral exploratory tree (Schiene A) ────────────────────────────────────

const EINZELPLAN_ORDER = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function einzelplanName(data: Data, ep: string): string {
  for (const p of Object.values(data.budget.posten)) if (p.einzelplan === ep) return p.einzelplan_name;
  return `Einzelplan ${ep}`;
}

export interface KameralTree {
  nodes: SankeyNode[];
  links: SankeyLink[];
  nav: Record<string, string>; // node name → Einzelplan id
  total: number;
}

/**
 * Pure expense tree for the exploratory view: Gesamtausgaben → Einzelplan →
 * Bereich. A strict tree (every Bereich has exactly one Einzelplan parent), so
 * the Sankey is planar — no crossing streams. Income is shown on its own pages.
 */
export function kameralExpenseTree(
  data: Data,
  year: number,
  haushalt?: Haushalt,
  capPerEp = 6,
): KameralTree {
  const eps = new Map<string, { total: number; name: string; bereiche: Map<string, number> }>();
  let total = 0;
  for (const f of factsOfYear(data.budget, year)) {
    if (f.ansatz == null) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || p.ea !== "A") continue;
    if (haushalt && p.haushalt !== haushalt) continue;
    const e = eps.get(p.einzelplan) ?? { total: 0, name: p.einzelplan_name, bereiche: new Map() };
    e.total += f.ansatz;
    e.bereiche.set(p.glz.slice(0, 2), (e.bereiche.get(p.glz.slice(0, 2)) ?? 0) + f.ansatz);
    eps.set(p.einzelplan, e);
    total += f.ansatz;
  }

  const ROOT = "Gesamtausgaben";
  const { nodes, add: addNode } = sankeyNodeSet();
  const links: SankeyLink[] = [];
  const nav: Record<string, string> = {};

  addNode(ROOT, "#a8a193", 0);
  for (const ep of EINZELPLAN_ORDER) {
    const e = eps.get(ep);
    if (!e || e.total <= 0) continue;
    const color = EINZELPLAN_COLORS[ep] ?? "#999";
    const epName = addNode(`${ep} · ${e.name}`, color, 1);
    nav[epName] = ep;
    links.push({ source: ROOT, target: epName, value: Math.round(e.total) });

    const sorted = [...e.bereiche.entries()].sort((a, b) => b[1] - a[1]);
    const head = sorted.slice(0, capPerEp);
    const tail = sorted.slice(capPerEp);
    const bShades = shades(color, head.length + (tail.length ? 1 : 0), 0.08, 0.55);
    head.forEach(([ab, v], i) => {
      if (v <= 0) return;
      links.push({ source: epName, target: addNode(abschnittName(data.labels, ab), bShades[i], 2), value: Math.round(v) });
    });
    const rest = tail.reduce((s, [, v]) => s + v, 0);
    if (rest > 0) {
      links.push({ source: epName, target: addNode(`Weitere Bereiche (${tail.length})`, bShades[head.length], 2), value: Math.round(rest) });
    }
  }
  return { nodes, links, nav, total };
}

export interface EinrichtungAmount {
  glz: string;
  label: string;
  value: number;
  themes: string[];
}

export interface BereichSection {
  code: string;
  label: string;
  total: number;
  einrichtungen: EinrichtungAmount[];
}

/**
 * Untergruppen: die Unterabschnitte des amtlichen Gliederungsplans, soweit sie
 * im Bestand mehr als eine Einrichtung fassen. Der Plan kennt sie nur in
 * wenigen Abschnitten (Schulen, Volksbildung, Jugendhilfe, Versorgung); wo
 * eine Nummer nur eine Einrichtung trägt, sagt die Ebene nichts Eigenes.
 */
export function untergruppen(data: Data): Map<string, { label: string; glz: string[] }> {
  const amtlich = data.labels.unterabschnitt ?? {};
  const out = new Map<string, { label: string; glz: string[] }>();
  for (const p of Object.values(data.budget.posten)) {
    const ua = p.glz.slice(0, 3);
    if (!amtlich[ua]) continue;
    const g = out.get(ua) ?? { label: amtlich[ua], glz: [] };
    if (!g.glz.includes(p.glz)) g.glz.push(p.glz);
    out.set(ua, g);
  }
  for (const [ua, g] of out) if (g.glz.length < 2) out.delete(ua);
  return out;
}

export interface Untergruppe {
  code: string;
  label: string;
  total: number;
  einrichtungen: EinrichtungAmount[];
}

/**
 * Die Einrichtungen eines Bereichs, unter ihrer Untergruppe gebündelt, wo
 * mindestens zwei zusammenkommen. Gruppen und einzelne Einrichtungen stehen
 * gemischt, der größte Betrag zuerst.
 */
export function mitUntergruppen<E extends EinrichtungAmount>(data: Data, einrichtungen: E[]): (E | (Untergruppe & { einrichtungen: E[] }))[] {
  const gruppen = untergruppen(data);
  const out: (E | (Untergruppe & { einrichtungen: E[] }))[] = [];
  const offen = new Map<string, Untergruppe & { einrichtungen: E[] }>();
  for (const e of einrichtungen) {
    const ua = e.glz.slice(0, 3);
    const g = gruppen.get(ua);
    if (!g) {
      out.push(e);
      continue;
    }
    let gruppe = offen.get(ua);
    if (!gruppe) {
      gruppe = { code: ua, label: g.label, total: 0, einrichtungen: [] };
      offen.set(ua, gruppe);
      out.push(gruppe);
    }
    gruppe.total += e.value;
    gruppe.einrichtungen.push(e);
  }
  // Trägt eine Untergruppe in diesem Jahr nur eine Einrichtung, stünde
  // dieselbe Zahl zweimal untereinander: dann steht die Einrichtung allein.
  const zeilen = out.map((x) => ("total" in x && x.einrichtungen.length === 1 ? x.einrichtungen[0] : x));
  const betrag = (x: E | Untergruppe) => ("total" in x ? x.total : x.value);
  return zeilen.sort((a, b) => betrag(b) - betrag(a));
}

/** For one Einzelplan: its Bereiche, each with Einrichtungen and theme hints. */
export function einzelplanSections(
  data: Data,
  ep: string,
  year: number,
  haushalt?: Haushalt,
): BereichSection[] {
  const bereiche = new Map<string, Map<string, { label: string; value: number }>>();
  for (const f of factsOfYear(data.budget, year)) {
    if (f.ansatz == null) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || p.ea !== "A" || p.einzelplan !== ep) continue;
    if (haushalt && p.haushalt !== haushalt) continue;
    const ab = p.glz.slice(0, 2);
    if (!bereiche.has(ab)) bereiche.set(ab, new Map());
    const inner = bereiche.get(ab)!;
    const cur = inner.get(p.glz) ?? { label: (p.glz_text ?? p.glz).replace(/\s+/g, " ").trim(), value: 0 };
    cur.value += f.ansatz;
    inner.set(p.glz, cur);
  }
  const themeOf = (glz: string): string[] => {
    const hh = postenOfGlz(data.budget, glz)[0];
    if (!hh) return [];
    return (data.themes.assignment[hh.hhst_id] ?? []).map((t) => t.theme);
  };
  return [...bereiche.entries()]
    .map(([code, inner]) => {
      const einrichtungen = [...inner.entries()]
        .map(([glz, x]) => ({ glz, label: x.label, value: Math.round(x.value), themes: themeOf(glz) }))
        .filter((x) => x.value > 0)
        .sort((a, b) => b.value - a.value);
      return {
        code,
        label: abschnittName(data.labels, code),
        total: einrichtungen.reduce((s, e) => s + e.value, 0),
        einrichtungen,
      };
    })
    .filter((s) => s.total > 0)
    .sort((a, b) => b.total - a.total);
}

// ── Both-sides exploratory tree + income page (Schiene A) ────────────────────

/**
 * Top-level money picture: Gesamthaushalt → {Einnahmen, Ausgaben} → {Einnahme-
 * arten | Einzelpläne}. Two subtrees off one root → planar (no bowtie crossing).
 * Internal transfers are excluded so the picture isn't double-counted.
 */
const EINNAHMEN_NEUTRAL = "#bdb5a6";

export function kameralBothSidesTree(data: Data, year: number): KameralTree {
  const eps = new Map<string, { total: number; name: string }>();
  const inc = new Map<string, number>();
  let totEx = 0;
  let totIn = 0;
  for (const f of factsOfYear(data.budget, year)) {
    if (f.ansatz == null) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || isInternal(p)) continue;
    if (p.ea === "A") {
      const e = eps.get(p.einzelplan) ?? { total: 0, name: p.einzelplan_name };
      e.total += f.ansatz;
      eps.set(p.einzelplan, e);
      totEx += f.ansatz;
    } else {
      const c = incomeCategory(p);
      inc.set(c, (inc.get(c) ?? 0) + f.ansatz);
      totIn += f.ansatz;
    }
  }

  const { nodes, add } = sankeyNodeSet();
  const links: SankeyLink[] = [];
  const nav: Record<string, string> = {};

  // Bidirectional: Einnahmearten (left, depth 0) → Haushalt (center, depth 1)
  // → Einzelpläne (right, depth 2). A residual balances the two sides so the
  // central node reads cleanly (deficit covered by reserves, or surplus saved).
  const hub = add(`Haushalt ${year}`, "#a8a193", 1);

  // Income stays one neutral tone, so colour in this chart only ever means
  // "Einzelplan" (usability round 1: gold income shades reappeared among the
  // expenses and the two sides were mixed up).
  const incEntries = [...inc.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  incEntries.forEach(([cat, v]) => {
    const n = add(cat, EINNAHMEN_NEUTRAL, 0, "left");
    nav[n] = "/einnahmen";
    links.push({ source: n, target: hub, value: Math.round(v) });
  });
  if (totEx > totIn) {
    const n = add("Rücklagen / Finanzierung", EINNAHMEN_NEUTRAL, 0, "left");
    nav[n] = "/einnahmen";
    links.push({ source: n, target: hub, value: Math.round(totEx - totIn) });
  }

  for (const ep of EINZELPLAN_ORDER) {
    const e = eps.get(ep);
    if (!e || e.total <= 0) continue;
    const n = add(`${ep} · ${e.name}`, EINZELPLAN_COLORS[ep] ?? "#999", 2);
    nav[n] = `/einzelplan/${ep}`;
    links.push({ source: hub, target: n, value: Math.round(e.total) });
  }
  if (totIn > totEx) {
    const n = add("Rücklagenzuführung / Tilgung", "#7d756a", 2);
    links.push({ source: hub, target: n, value: Math.round(totIn - totEx) });
  }

  return { nodes, links, nav, total: Math.max(totIn, totEx) };
}

export interface IncomeGroup {
  key: string;
  label: string;
  value: number;
  posten: NamedAmount[];
}

/** Einnahmen grouped into laien categories, each with its biggest Posten. */
export function incomeByCategory(data: Data, year: number, hideInternal = true): IncomeGroup[] {
  const groups = new Map<string, { value: number; posten: Map<string, { label: string; value: number }> }>();
  for (const f of factsOfYear(data.budget, year)) {
    if (f.ansatz == null) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || p.ea !== "E") continue;
    if (hideInternal && isInternal(p)) continue;
    const cat = incomeCategory(p);
    const g = groups.get(cat) ?? { value: 0, posten: new Map() };
    g.value += f.ansatz;
    const label = [p.grz_text, p.glz_text ? `(${p.glz_text.replace(/\s+/g, " ").trim()})` : ""].filter(Boolean).join(" ");
    const cur = g.posten.get(f.hhst_id) ?? { label: label || f.hhst_id, value: 0 };
    cur.value += f.ansatz;
    g.posten.set(f.hhst_id, cur);
    groups.set(cat, g);
  }
  return [...groups.entries()]
    .map(([key, g]) => ({
      key,
      label: key,
      value: Math.round(g.value),
      posten: [...g.posten.entries()]
        .map(([hhst, x]) => ({ key: hhst, label: x.label, value: Math.round(x.value) }))
        .filter((x) => x.value > 0)
        .sort((a, b) => b.value - a.value),
    }))
    .filter((g) => g.value > 0)
    .sort((a, b) => b.value - a.value);
}

// ── Investitionen (Vermögenshaushalt), global ───────────────────────────────

export interface InvestmentX extends Investment {
  einzelplan: string;
}

export interface InvestmentsAll {
  items: InvestmentX[];
  totalInvest: number;
  totalFoerder: number;
}

/**
 * All real investments (Vermögenshaushalt, HG 9) per Einrichtung with their
 * earmarked income/Förderung (HG 3, excluding general financing & internal
 * transfers) and the net own contribution. Not theme-scoped.
 */
export function investmentsAll(data: Data, year: number): InvestmentsAll {
  const invest = new Map<string, number>();
  const foerder = new Map<string, number>();
  const label = new Map<string, string>();
  const ep = new Map<string, string>();

  for (const f of factsOfYear(data.budget, year)) {
    if (f.ansatz == null) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || p.haushalt !== "vermoegen") continue;
    if (isInternal(p) || isFinancing(p)) continue;
    if (p.grz[0] === "9") invest.set(p.glz, (invest.get(p.glz) ?? 0) + f.ansatz);
    else if (p.grz[0] === "3") foerder.set(p.glz, (foerder.get(p.glz) ?? 0) + f.ansatz);
    if (p.glz_text && !label.has(p.glz)) label.set(p.glz, p.glz_text.replace(/\s+/g, " ").trim());
    if (!ep.has(p.glz)) ep.set(p.glz, p.einzelplan);
  }

  const items = [...invest.entries()]
    .map(([glz, a]) => {
      const fo = foerder.get(glz) ?? 0;
      return {
        glz,
        label: label.get(glz) ?? glz,
        einzelplan: ep.get(glz) ?? glz[0],
        invest: Math.round(a),
        foerderung: Math.round(fo),
        netto: Math.round(a - fo),
      };
    })
    .filter((x) => x.invest > 0)
    .sort((a, b) => b.invest - a.invest);

  return {
    items,
    totalInvest: items.reduce((s, x) => s + x.invest, 0),
    totalFoerder: items.reduce((s, x) => s + x.foerderung, 0),
  };
}

// ── Investment projects (multi-year view) ───────────────────────────────────

/**
 * How an investment is counter-financed. Kept apart on purpose: lumping land
 * sales in with grants produced "funding quotas" above 300% for Baugebiete,
 * where the city develops land and sells it on.
 */
export type FundingKind = "foerderung" | "beitraege" | "verkauf" | "sonstige";

export const FUNDING_LABEL: Record<FundingKind, string> = {
  foerderung: "Förderung & Zuschüsse",
  beitraege: "Anliegerbeiträge",
  verkauf: "Verkaufserlöse",
  sonstige: "Sonstige Einnahmen",
};

export const FUNDING_COLOR: Record<FundingKind, string> = {
  foerderung: "#0a9e4c",
  beitraege: "#b8964e",
  verkauf: "#009ac7",
  sonstige: "#8a7a5c",
};

function fundingKind(grz: string): FundingKind {
  if (grz.startsWith("36")) return "foerderung";
  if (grz.startsWith("35")) return "beitraege";
  if (grz.startsWith("34") || grz.startsWith("33")) return "verkauf";
  return "sonstige";
}

export type Funding = Record<FundingKind, number>;

/** Das Jahr dieser Zeile ist abgeschlossen: Es gibt ein Ergebnis, und es ist endgültig. */
const abgeschlossen = (f: Fact) => f.ergebnis != null && !f.provisional;

/**
 * Der Betrag, der in einem Jahr tatsächlich galt: das Ergebnis der
 * Jahresrechnung, sobald das Jahr abgeschlossen ist, sonst der Ansatz.
 *
 * Bei Investitionen ist das der einzige Wert, der sich über Jahre addieren
 * lässt. Was in einem Jahr nicht gebaut wird, steht im nächsten wieder im
 * Ansatz; die Summe der Ansätze zählt dasselbe Geld mehrfach. Am Hallenbad
 * standen 2016 bis 2025 zusammen 31 Mio. € in den Plänen, ausgegeben wurden 16.
 */
export function istOderPlan(f: Fact): number | null {
  return abgeschlossen(f) ? f.ergebnis : f.ansatz;
}

/** Jahre ohne Jahresabschluss: dort steht der Ansatz, und die Oberfläche sagt es. */
export function planJahre(data: Data): Set<number> {
  const offen = new Set(data.budget.meta.years);
  for (const f of data.budget.facts) if (abgeschlossen(f)) offen.delete(f.year);
  return offen;
}

/** Ergebnis, wo es eines gibt, sonst der Ansatz: eine Reihe aus dem, was galt. */
export function istOderPlanReihe(s: YearSeries): (number | null)[] {
  return s.years.map((y, i) => (s.ergebnis[i] != null && !s.provisional.has(y) ? s.ergebnis[i] : s.ansatz[i]));
}
const emptyFunding = (): Funding => ({ foerderung: 0, beitraege: 0, verkauf: 0, sonstige: 0 });

export interface InvestProject {
  glz: string;
  label: string;
  einzelplan: string;
  /** years carrying an Ansatz, ascending */
  years: number[];
  first: number;
  last: number;
  /** already running when the data starts / still running when it ends */
  offenAnfang: boolean;
  offenEnde: boolean;
  /** budgeted in nearly every year — a standing line, not a single project */
  daueransatz: boolean;
  /**
   * Gross investment over all years, and in the selected year: Ergebnis in
   * abgeschlossenen Jahren, Ansatz in offenen (istOderPlan). `ist` und `plan`
   * sind die beiden Teile von `total`, `geplant` die Summe der Ansätze der
   * abgeschlossenen Jahre, zum Vergleich mit `ist`.
   */
  total: number;
  ist: number;
  plan: number;
  geplant: number;
  imJahr: number;
  funding: Funding;
  /** nur aus abgeschlossenen Jahren, passend zu `ist` */
  fundingIst: Funding;
  fundingImJahr: Funding;
  /** total minus all counter-financing */
  eigenanteil: number;
  eigenanteilImJahr: number;
}

/**
 * Investments grouped as projects (one Gliederung = one Vorhaben), summed over
 * their whole runtime. The runtime is derived from the data: a project exists
 * in the years it carries an Ansatz. Since the data starts in the first and
 * ends in the last available year, projects touching either edge are flagged as
 * open-ended rather than silently truncated.
 */
export function investmentProjects(data: Data, year: number): InvestProject[] {
  const years = data.budget.meta.years;
  const firstYear = years[0];
  const lastYear = years[years.length - 1];

  interface Acc {
    label: string;
    einzelplan: string;
    byYear: Map<number, number>;
    ist: number;
    plan: number;
    geplant: number;
    funding: Funding;
    fundingIst: Funding;
    fundingImJahr: Funding;
  }
  const acc = new Map<string, Acc>();
  const get = (p: Posten): Acc => {
    let a = acc.get(p.glz);
    if (!a) {
      a = {
        label: (p.glz_text ?? p.glz).replace(/\s+/g, " ").trim(),
        einzelplan: p.einzelplan,
        byYear: new Map(),
        ist: 0,
        plan: 0,
        geplant: 0,
        funding: emptyFunding(),
        fundingIst: emptyFunding(),
        fundingImJahr: emptyFunding(),
      };
      acc.set(p.glz, a);
    }
    return a;
  };

  for (const f of data.budget.facts) {
    const wert = istOderPlan(f) ?? 0;
    // Weder geplant noch gebucht: die Zeile trägt nichts zur Laufzeit bei.
    if (!f.ansatz && !wert) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || p.haushalt !== "vermoegen" || isInternal(p) || isFinancing(p)) continue;
    const fertig = abgeschlossen(f);
    if (p.ea === "A" && p.grz[0] === "9") {
      const a = get(p);
      a.byYear.set(f.year, (a.byYear.get(f.year) ?? 0) + wert);
      if (fertig) {
        a.ist += wert;
        a.geplant += f.ansatz ?? 0;
      } else {
        a.plan += wert;
      }
    } else if (p.ea === "E" && p.grz[0] === "3") {
      const a = get(p);
      const kind = fundingKind(p.grz);
      a.funding[kind] += wert;
      if (fertig) a.fundingIst[kind] += wert;
      if (f.year === year) a.fundingImJahr[kind] += wert;
    }
  }

  const out: InvestProject[] = [];
  for (const [glz, a] of acc) {
    const ys = [...a.byYear.keys()].sort((x, y) => x - y);
    if (!ys.length) continue;
    const total = [...a.byYear.values()].reduce((s, v) => s + v, 0);
    if (total <= 0) continue;
    const sum = (f: Funding) => f.foerderung + f.beitraege + f.verkauf + f.sonstige;
    const imJahr = a.byYear.get(year) ?? 0;
    out.push({
      glz,
      label: a.label,
      einzelplan: a.einzelplan,
      years: ys,
      first: ys[0],
      last: ys[ys.length - 1],
      offenAnfang: ys[0] === firstYear,
      offenEnde: ys[ys.length - 1] === lastYear,
      daueransatz: ys.length >= years.length - 1,
      total: Math.round(total),
      ist: Math.round(a.ist),
      plan: Math.round(a.plan),
      geplant: Math.round(a.geplant),
      imJahr: Math.round(imJahr),
      funding: a.funding,
      fundingIst: a.fundingIst,
      fundingImJahr: a.fundingImJahr,
      eigenanteil: Math.round(total - sum(a.funding)),
      eigenanteilImJahr: Math.round(imJahr - sum(a.fundingImJahr)),
    });
  }
  return out.sort((a, b) => b.total - a.total);
}

// ── Income-category time series + stacked investments ───────────────────────

/** Ansatz/Ergebnis per year for one income category (e.g. "Gewerbesteuer"). */
export function incomeCategorySeries(data: Data, category: string): YearSeries {
  return aggSeries(data, (p) => p.ea === "E" && !isInternal(p) && incomeCategory(p) === category);
}

export interface StackSeries {
  name: string;
  color: string;
  data: number[];
}
export interface InvestmentStacked {
  years: number[];
  series: StackSeries[];
}

/**
 * Investment (Vermögenshaushalt, HG 9) per year, stacked by Einzelplan:
 * Ergebnis in abgeschlossenen Jahren, Ansatz in offenen (istOderPlan). The
 * biggest single Vorhaben get their own shade of the Einzelplan colour; the rest
 * of each Einzelplan is pooled into "Sonstige · <Einzelplan>". Grouping stays
 * kameral (not thematic) so the stack is a true partition of the total.
 */
export function investmentStacked(data: Data, topN = 12): InvestmentStacked {
  const years = data.budget.meta.years;
  const items = new Map<string, { label: string; ep: string; year: Map<number, number>; total: number }>();

  for (const f of data.budget.facts) {
    const wert = istOderPlan(f);
    if (wert == null) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || p.haushalt !== "vermoegen" || isInternal(p) || isFinancing(p) || p.grz[0] !== "9") continue;
    const it = items.get(p.glz) ?? { label: (p.glz_text ?? p.glz).replace(/\s+/g, " ").trim(), ep: p.einzelplan, year: new Map(), total: 0 };
    it.year.set(f.year, (it.year.get(f.year) ?? 0) + wert);
    it.total += wert;
    items.set(p.glz, it);
  }

  const all = [...items.values()].filter((i) => i.total > 0).sort((a, b) => b.total - a.total);
  const top = all.slice(0, topN);
  const rest = all.slice(topN);

  // group: Einzelplan → { tops, restYear, total }
  type Item = (typeof all)[number];
  interface EpGroup { tops: Item[]; restYear: Map<number, number>; total: number }
  const byEp = new Map<string, EpGroup>();
  const group = (ep: string): EpGroup => {
    let g = byEp.get(ep);
    if (!g) { g = { tops: [], restYear: new Map(), total: 0 }; byEp.set(ep, g); }
    return g;
  };
  for (const it of top) {
    const g = group(it.ep);
    g.tops.push(it);
    g.total += it.total;
  }
  for (const it of rest) {
    const g = group(it.ep);
    for (const [y, v] of it.year) g.restYear.set(y, (g.restYear.get(y) ?? 0) + v);
    g.total += it.total;
  }

  const series: StackSeries[] = [];
  const epsSorted = [...byEp.entries()].sort((a, b) => b[1].total - a[1].total);
  for (const [ep, g] of epsSorted) {
    const base = EINZELPLAN_COLORS[ep] ?? "#999";
    const label = einzelplanName(data, ep);
    const n = g.tops.length + (g.restYear.size ? 1 : 0);
    const sh = shades(base, n, -0.1, 0.55);
    let i = 0;
    for (const it of g.tops) {
      series.push({ name: it.label, color: sh[i++], data: years.map((y) => Math.round(it.year.get(y) ?? 0)) });
    }
    if (g.restYear.size) {
      series.push({ name: `Sonstige · ${label}`, color: sh[i], data: years.map((y) => Math.round(g.restYear.get(y) ?? 0)) });
    }
  }
  return { years, series };
}

// ── Search index ────────────────────────────────────────────────────────────

/**
 * Wortschatz der Trefferarten. Jeder Eintrag im Index traegt genau eines
 * dieser Woerter — so kann keine neue Art die Grammatik der Liste unterlaufen.
 */
export type SearchArt =
  | "Seite"
  | "Kostenblock"
  | "Einnahmeart"
  | "Einzelplan"
  | "Bereich"
  | "Untergruppe"
  | "Einrichtung"
  | "Posten";

export interface SearchItem {
  label: string;
  /** immer gesetzt: was der Treffer ist */
  art: SearchArt;
  /** wo er sitzt: die naechsthoehere Ebene mit Namen. Leer nur, wo es keine gibt. */
  ort?: string;
  route: string;
  /** numbers that find this item by prefix (Einzelplan, Gliederung, Haushaltsstelle) */
  keys?: string[];
  /**
   * 0 = overview entities, 1 = single Posten; Posten rank below at equal match
   * quality. Einrichtungen sit just behind the overview (`HINTER_UEBERBLICK`).
   */
  rank?: number;
  /** further words that find the item, ranked behind the label like a synonym */
  stichworte?: string[];
  /**
   * Icon of the result row. With `farbe` it says where in the budget the hit
   * sits (Einzelplan icon and colour, on every level below it); without, it is
   * a page of the app and stays grey.
   */
  icon?: Icon;
  farbe?: string;
  /** official number, right-aligned: 2 · 21xx · 2110 · 2110.4107 */
  nummer?: string;
  /**
   * Texte, die nur mitsuchen: Kontotext, Erläuterung der Kämmerei, Suchwörter.
   * `zeigen` heißt, der Text darf als Grund des Treffers in der Zeile stehen.
   * `geerbt` trägt eine Einrichtung für Suchwörter ihrer internen Verrechnungen.
   */
  kontext?: { text: string; zeigen?: "erlaeuterung" | "suchwort"; geerbt?: boolean }[];
  /** gesetzt von searchRank: warum ein Treffer passt, wenn nicht schon am Namen sichtbar */
  grund?: string;
}

const cleanText = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Searchable entities: pages of the app, cost blocks and every level of the
 * budget down to the single Posten. Die Themen fehlen, solange ihre Zuordnung
 * gesperrt ist: ein Treffer führte nur auf „Derzeit nicht verfügbar“. Many Posten share a name across
 * Einrichtungen (the same Gruppierung in 143 facilities), so a Posten's sub
 * line always names its Einrichtung and number.
 *
 * Who wins at equal match quality is `rank`: everything that gives an overview
 * stands before the 4.306 single Posten.
 */
export function searchIndex(data: Data): SearchItem[] {
  const items: SearchItem[] = [];
  for (const s of SEITEN) {
    // Die Stichworte bleiben Suchhilfe, sie sind kein Ort und stehen nicht mehr
    // in der Zeile.
    items.push({ label: s.label, art: "Seite", ort: s.ort, route: s.route, stichworte: s.stichworte, icon: s.icon });
  }
  for (const key of ORDER) {
    const agg = data.aggregatoren?.[key];
    if (!agg) continue;
    items.push({
      label: agg.title,
      art: "Kostenblock",
      ort: "Querschnitt",
      route: `/erkunden/querschnitte/${key}`,
      icon: ICON[key],
      farbe: COLOR[key],
    });
  }
  // Einnahmearten haben eigene Seiten. Sie stehen wie die Kostenblöcke als
  // Querschnitt neben der Gliederung: eine Farbe für alle, weil die Art zählt,
  // nicht welche. Interne Verrechnungen sind keine Einnahme, die jemand sucht.
  const arten = new Set<string>();
  for (const p of Object.values(data.budget.posten)) {
    if (p.ea === "E" && !isInternal(p)) arten.add(incomeCategory(p));
  }
  for (const name of [...arten].sort()) {
    items.push({
      label: name,
      art: "Einnahmeart",
      ort: "Einnahmen",
      route: `/erkunden/einnahmen/${kennung(name)}`,
      icon: TrayArrowDown,
      farbe: EINNAHMEART_COLOR,
    });
  }
  const eps = new Map<string, string>();
  for (const p of Object.values(data.budget.posten)) if (!eps.has(p.einzelplan)) eps.set(p.einzelplan, p.einzelplan_name);
  for (const [ep, name] of [...eps].sort()) {
    items.push({
      label: `${ep} · ${name}`,
      art: "Einzelplan",
      route: `/einzelplan/${ep}`,
      keys: [ep],
      ...kategorie(ep),
      nummer: ep,
    });
  }
  const bereiche = new Map<string, string>();
  for (const p of Object.values(data.budget.posten)) {
    const ab = p.glz.slice(0, 2);
    if (!bereiche.has(ab)) bereiche.set(ab, p.einzelplan_name);
  }
  for (const [ab, epName] of [...bereiche].sort()) {
    items.push({
      label: abschnittName(data.labels, ab),
      art: "Bereich",
      ort: epName,
      route: `/bereich/${ab}`,
      keys: [ab],
      ...kategorie(ab[0]),
      nummer: `${ab}xx`,
    });
  }
  for (const [ua, g] of [...untergruppen(data)].sort()) {
    items.push({
      label: g.label,
      art: "Untergruppe",
      ort: abschnittName(data.labels, ua.slice(0, 2)),
      route: `/bereich/${ua}`,
      keys: [ua],
      ...kategorie(ua[0]),
      nummer: `${ua}x`,
    });
  }
  // Interne Verrechnungen stehen nicht in der Suche (unten übersprungen). Ihre
  // Suchwörter gingen sonst mit verloren: „Spielplatz“ hängt an der Bauhof-
  // Verrechnung der Kinderspielplätze. Sie finden die Einrichtung der Stelle.
  const geerbt = new Map<string, string[]>();
  for (const p of Object.values(data.budget.posten)) {
    const such = isInternal(p) ? data.erlaeuterungen?.stellen[p.hhst_id]?.such : undefined;
    if (such) geerbt.set(p.glz, [...(geerbt.get(p.glz) ?? []), ...such]);
  }
  const seen = new Set<string>();
  for (const p of Object.values(data.budget.posten)) {
    if (p.glz_text && !seen.has(p.glz)) {
      seen.add(p.glz);
      items.push({
        label: cleanText(p.glz_text),
        art: "Einrichtung",
        ort: abschnittName(data.labels, p.glz.slice(0, 2)),
        route: `/einrichtung/${p.glz}`,
        keys: [p.glz],
        rank: HINTER_UEBERBLICK,
        ...(geerbt.has(p.glz)
          ? { kontext: geerbt.get(p.glz)!.map((text) => ({ text, zeigen: "suchwort" as const, geerbt: true })) }
          : {}),
        ...kategorie(p.einzelplan),
        nummer: p.glz,
      });
    }
  }
  for (const p of Object.values(data.budget.posten)) {
    if (isInternal(p)) continue;
    // Derselbe Name steht in vielen Einrichtungen, und ein Bad hat Gebuehren,
    // Betriebskosten und Hochbaumassnahmen nebeneinander: beides muss die
    // zweite Zeile auseinanderhalten.
    const seite = p.ea === "E" ? "Einnahme" : p.haushalt === "vermoegen" ? "Investition" : null;
    const wo = cleanText(p.glz_text ?? "") || abschnittName(data.labels, p.glz.slice(0, 2));
    const erl = data.erlaeuterungen?.stellen[p.hhst_id];
    const kontext: NonNullable<SearchItem["kontext"]> = [
      ...(p.kontotext ? [{ text: cleanText(p.kontotext) }] : []),
      ...(erl?.text ?? []).map((t) => ({ text: cleanText(t), zeigen: "erlaeuterung" as const })),
      ...(erl?.such ?? []).map((t) => ({ text: t, zeigen: "suchwort" as const })),
    ];
    items.push({
      label: cleanText(p.grz_text ?? p.hhst_id),
      art: "Posten",
      ort: seite ? `${wo} · ${seite}` : wo,
      route: `/posten/${p.hhst_id}`,
      keys: [p.hhst_id],
      rank: 1,
      ...kategorie(p.einzelplan),
      nummer: p.hhst_id,
      ...(kontext.length ? { kontext } : {}),
    });
  }
  // Verweise aus Alltagswörtern suchen mit wie die Stichworte einer Seite.
  for (const it of items) {
    const verweis = VERWEISE[it.route];
    if (verweis) it.stichworte = [...(it.stichworte ?? []), ...verweis];
  }
  return items;
}

/**
 * Einrichtungen stehen hinter Bereich, Einnahmeart und Kostenblock, wenn der
 * Treffer gleich gut ist: „kita“ zeigt zuerst alle Kitas zusammen, dann die
 * einzelnen Häuser. Ein Punkt (rank × 200) ist mehr, als eine Namenslänge
 * ausmacht, und weniger als jeder Unterschied in der Trefferstelle.
 */
const HINTER_UEBERBLICK = 0.005;

/** Icon and colour of the Einzelplan a hit belongs to — the same on every level. */
function kategorie(ep: string): { icon: Icon; farbe: string } {
  const k = einzelplanKategorie(ep);
  return { icon: k.icon, farbe: k.farbe };
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Everyday words mapped to the terms the budget actually uses (usability round
 * 1: "Müll" found nothing). Keys and targets are normalised like `norm`; every
 * target occurs in the data.
 */
const SYNONYME: Record<string, string[]> = {
  mull: ["abfall", "mullabfuhr", "wertstoff", "entsorgung"],
  muell: ["abfall", "mullabfuhr", "wertstoff", "entsorgung"],
  kita: ["kindertageseinrichtung", "kindergarten", "kinderkrippe", "kinderhort", "kinderhaus", "kiga"],
  kindertagesstatte: ["kindertageseinrichtung", "kindergarten", "kinderkrippe", "kinderhort", "kinderhaus", "kiga"],
  kinderbetreuung: ["kindertageseinrichtung", "kindergarten", "kinderkrippe", "kinderhort", "kinderhaus", "kiga"],
  schwimmbad: ["hallenbad", "freibad", "schwimmhalle"],
  bibliothek: ["bucherei"],
  abwasser: ["kanal", "entwasserung", "klaranlage"],
  friedhof: ["bestattung"],
  beerdigung: ["bestattung", "friedhof"],
  sporthalle: ["turnhalle", "sportanlage"],
  vhs: ["volkshochschule"],
  schnee: ["winterdienst"],
  strasse: ["straße"],
  strom: ["energie"],
  jugendzentrum: ["jugendhaus", "jugendarbeit"],
  volksfest: ["fruhlingsfest", "herbstschau"],
  parkgebuhr: ["parkplatzgebuhr"],
  // „Wohungsbau“ ist ein Tippfehler der Quelle (Hopfenstr. 22).
  wohnen: ["wohnung", "wohungsbau"],
  wohnungen: ["wohnungsbau", "wohungsbau"],
  sozialwohnung: ["sozialer wohnungsbau", "sozialer wohungsbau"],
  stadtentwicklung: ["stadtebauliche planung", "bebauungspl", "bauleitpl"],
  bauen: ["bauverwaltung", "hochbau", "tiefbau", "baugeb"],
};

/** The query itself plus the targets of every synonym it starts or completes. */
function suchbegriffe(q: string): string[] {
  const extra = Object.entries(SYNONYME)
    .filter(([k]) => q.startsWith(k) || (q.length >= 3 && k.startsWith(q)))
    .flatMap(([, v]) => v);
  return [q, ...new Set(extra)];
}

/** Penalty for a hit that is not in the label itself: synonym or Stichwort. */
const UMWEG = 50;
/** Penalty for a hit only in the texts that search along (Kontotext, Erläuterung). */
const KONTEXT = 150;
/** What a single Posten ranks below everything that gives an overview. */
const POSTEN = 200;

type Fund = { score: number; grund?: string };

const imWort = (c: string | undefined) => c != null && /[a-z0-9ß]/.test(c);

/**
 * Wo ein Suchwort im Text steht. Ab drei Buchstaben überall, auch mitten im
 * Wort: „bad“ findet das Hallenbad. Zwei Buchstaben zählen nur am Anfang eines
 * Wortes, ein einzelner nur als ganzes Wort, sonst fände „it“ jede Kita und
 * das „b“ in „grundsteuer b“ jede Bewirtschaftung.
 */
function stelle(l: string, t: string): number {
  if (t.length > 2) return l.indexOf(t);
  for (let i = l.indexOf(t); i >= 0; i = l.indexOf(t, i + 1)) {
    if (!imWort(l[i - 1]) && (t.length > 1 || !imWort(l[i + 1]))) return i;
  }
  return -1;
}

/** Best place of one search word in an item: label, Stichworte, then the texts that search along. */
function fundstelle(it: SearchItem, begriffe: string[], mitOrt: boolean): Fund | null {
  const texte: { l: string; malus: number; grund?: string }[] = [
    { l: norm(it.label), malus: 0 },
    ...(it.stichworte ?? []).map((w) => ({ l: norm(w), malus: UMWEG })),
    ...(mitOrt && it.ort ? [{ l: norm(it.ort), malus: UMWEG }] : []),
    ...(it.kontext ?? []).map((k) => ({
      l: norm(k.text),
      // Ein geerbtes Suchwort wiegt so viel wie an seinem Posten, nicht mehr.
      malus: KONTEXT + (k.geerbt ? POSTEN : 0),
      grund: k.zeigen === "erlaeuterung" ? `„${k.text}“` : k.zeigen === "suchwort" ? `Suchwort: ${k.text}` : undefined,
    })),
  ];
  let best: Fund | null = null;
  let satz: string | undefined;
  for (const { l, malus, grund } of texte) {
    begriffe.forEach((t, n) => {
      const i = stelle(l, t);
      if (i < 0) return;
      const score = (i === 0 ? 0 : 100) + i + l.length * 0.01 + (n > 0 ? UMWEG : 0) + malus;
      if (!best || score < best.score) best = { score, grund };
      if (grund?.startsWith("„")) satz ??= grund;
    });
  }
  // Passt auch die Erläuterung, sagt ihr Satz mehr als das Suchwort.
  const b = best as Fund | null;
  return b && satz && b.grund?.startsWith("Suchwort") ? { ...b, grund: satz } : b;
}

/**
 * Rank search items for a query. Numbers match the item keys by prefix, the
 * shortest key first. Words match the label: prefix before substring, shortest
 * first, synonym hits after direct hits; a page's Stichworte rank like a
 * synonym, the texts that search along (Kontotext, Erläuterung, Suchwörter)
 * after that. Several words must all be found, each wherever it fits best,
 * the place of the item (`ort`) included: „Zuschuss Kultur“ finds a Zuschuss
 * in the Kulturpflege. Single Posten come after overview entities of the same
 * match quality.
 */
export function searchRank(items: SearchItem[], query: string, limit = 10): SearchItem[] {
  const q = norm(query.trim());
  if (!q) return [];
  const zahl = /^\d/.test(q);
  // Die Synonyme einmal je Suche, nicht je Eintrag. Sie gelten je Wort, für
  // die ganze Eingabe nur, wenn sie ein Wort ist: sonst fände „kita gebühren“
  // alles, was „kita“ findet, und die Gebühren zählten nicht.
  const woerter = q.split(/\s+/).filter(Boolean).map(suchbegriffe);
  const ganzB = woerter.length > 1 ? [q] : suchbegriffe(q);
  const scored: { it: SearchItem; score: number; grund?: string }[] = [];
  for (const it of items) {
    let best = Infinity;
    let grund: string | undefined;
    if (zahl) {
      for (const k of it.keys ?? []) if (k.startsWith(q)) best = Math.min(best, k.length);
    } else {
      // Erst die ganze Eingabe am Stück, wie bisher; mehrere Wörter dann einzeln.
      const ganz = fundstelle(it, ganzB, false);
      if (ganz) {
        best = ganz.score;
        grund = ganz.grund;
      }
      if (woerter.length > 1) {
        const funde = woerter.map((w) => fundstelle(it, w, true));
        if (funde.every((f) => f)) {
          const score = UMWEG + funde.reduce((s, f) => s + f!.score, 0) / funde.length;
          if (score < best) {
            best = score;
            grund = funde.find((f) => f!.grund)?.grund;
          }
        }
      }
    }
    if (best < Infinity) scored.push({ it, score: best + (it.rank ?? 0) * POSTEN, grund });
  }
  return scored
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((x) => (x.grund ? { ...x.it, grund: x.grund } : x.it));
}

// ── "Wofür zahle ich?" — expense share by primary theme ─────────────────────

export interface ShareNode {
  label: string;
  amount: number;
  share: number;
}
export interface ThemeShare extends ShareNode {
  theme: string;
  color: string;
  /** one level deeper: Bereiche contributing to this theme (primary) */
  children: ShareNode[];
}

export interface EinzelplanShare extends ShareNode {
  ep: string;
  color: string;
  /**
   * gross expenses and the part of them covered by own income; a surplus is not
   * counted, so ausgaben − einnahmen is exactly `amount`
   */
  ausgaben: number;
  einnahmen: number;
  /** one level deeper: the Bereiche (Abschnitte) that add up to `amount` */
  children: ShareNode[];
  /** set where the entry is a use of general funds from Einzelplan 9, not an Einzelplan */
  sonder?: "kreisumlage" | "zinsen";
}

const KREISUMLAGE = "9000.8321";

/**
 * Was allgemeine Mittel tragen müssen, als Anteil am Ganzen. Drives the
 * "Wofür zahle ich?" calculator.
 *
 * Bilanziert wird je Bereich (Abschnitt, z. B. Obdachlosenhilfe): Gebühren und
 * Förderung mindern nur den Bereich, in dem sie anfallen. Ein Überschuss zählt
 * mit 0 und mindert keinen Nachbarn — ein Grundstücksverkauf refinanziert nicht
 * die Wasserversorgung. Darum gehen die Bereiche genau im Einzelplan auf.
 *
 * Einzelplan 9 fällt heraus: Seine Einnahmen sind die Steuern und Zuweisungen
 * selbst, also die Quelle und keine Refinanzierung. Zwei seiner Ausgaben stehen
 * aber als eigene Einträge darin: die Kreisumlage, die größte Verwendung dieser
 * Mittel, und die Zinsen, der Preis der Kredite. Die Tilgung nicht: Investitionen
 * zählen schon voll im Jahr ihrer Ausgabe, und die Tilgung zahlt nur den Kredit
 * zurück, mit dem sie bezahlt wurden. Kreditaufnahmen mindern darum auch nichts.
 */
export function netBurdenByEinzelplan(data: Data, year: number): EinzelplanShare[] {
  const acc = new Map<string, { a: number; bereiche: Map<string, number> }>();
  let zinsen = 0;
  for (const f of factsOfYear(data.budget, year)) {
    if (f.ansatz == null) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || isInternal(p)) continue;
    if (p.einzelplan === "9") {
      // Gruppierung 80 sind Zinsausgaben, 20 Zinseinnahmen.
      if (p.ea === "A" && p.grz.startsWith("80")) zinsen += f.ansatz;
      if (p.ea === "E" && p.grz.startsWith("20")) zinsen -= f.ansatz;
      continue;
    }
    const t = acc.get(p.einzelplan) ?? { a: 0, bereiche: new Map() };
    if (p.ea === "A") t.a += f.ansatz;
    const ab = p.glz.slice(0, 2);
    t.bereiche.set(ab, (t.bereiche.get(ab) ?? 0) + (p.ea === "A" ? f.ansatz : -f.ansatz));
    acc.set(p.einzelplan, t);
  }

  const plaene = [...acc.entries()]
    .map(([ep, t]) => {
      const bereiche = [...t.bereiche.entries()].filter(([, v]) => v > 0);
      return { ep, a: t.a, bereiche, net: bereiche.reduce((s, [, v]) => s + v, 0) };
    })
    .filter((x) => x.net > 0);
  const kreisumlage = factsOfHhst(data.budget, KREISUMLAGE).find((f) => f.year === year)?.ansatz ?? 0;
  const total = plaene.reduce((s, x) => s + x.net, 0) + kreisumlage + Math.max(0, zinsen);

  const zeilen: EinzelplanShare[] = plaene.map(({ ep, a, bereiche, net }) => ({
    ep,
    label: einzelplanName(data, ep),
    color: EINZELPLAN_COLORS[ep] ?? "#999",
    amount: Math.round(net),
    share: total ? net / total : 0,
    ausgaben: Math.round(a),
    einnahmen: Math.round(a) - Math.round(net),
    children: bereiche
      .map(([ab, v]) => ({ label: abschnittName(data.labels, ab), amount: Math.round(v), share: total ? v / total : 0 }))
      .filter((c) => c.amount > 0)
      .sort((x, y) => y.amount - x.amount),
  }));
  for (const [sonder, label, betrag] of [
    ["kreisumlage", "Kreisumlage", kreisumlage],
    ["zinsen", "Zinsen", zinsen],
  ] as const) {
    if (betrag <= 0) continue;
    zeilen.push({
      ep: "9",
      label,
      color: EINZELPLAN_COLORS["9"],
      amount: Math.round(betrag),
      share: betrag / total,
      ausgaben: Math.round(betrag),
      einnahmen: 0,
      children: [],
      sonder,
    });
  }
  return zeilen.sort((x, y) => y.amount - x.amount);
}

/**
 * Expense split as a true partition (each Posten counts to its PRIMARY theme
 * only), so the shares sum to 100%. Each theme carries its Bereiche one level
 * deeper. Internal transfers excluded. Drives the "Wofür zahle ich?" calculator.
 */
export function expenseShareByPrimaryTheme(data: Data, year: number): ThemeShare[] {
  const acc = new Map<string, { amount: number; bereiche: Map<string, number> }>();
  let total = 0;
  for (const f of factsOfYear(data.budget, year)) {
    if (f.ansatz == null) continue;
    const p = data.budget.posten[f.hhst_id];
    if (!p || p.ea !== "A" || isInternal(p)) continue;
    const primary = data.themes.assignment[f.hhst_id]?.[0]?.theme ?? "verwaltung_finanzen";
    const t = acc.get(primary) ?? { amount: 0, bereiche: new Map() };
    t.amount += f.ansatz;
    const ab = p.glz.slice(0, 2);
    t.bereiche.set(ab, (t.bereiche.get(ab) ?? 0) + f.ansatz);
    acc.set(primary, t);
    total += f.ansatz;
  }
  return [...acc.entries()]
    .map(([theme, t]) => ({
      theme,
      label: data.themes.themes[theme]?.label ?? theme,
      color: data.themes.themes[theme]?.color ?? "#999",
      amount: Math.round(t.amount),
      share: total ? t.amount / total : 0,
      children: [...t.bereiche.entries()]
        .map(([ab, v]) => ({ label: abschnittName(data.labels, ab), amount: Math.round(v), share: total ? v / total : 0 }))
        .filter((c) => c.amount > 0)
        .sort((a, b) => b.amount - a.amount),
    }))
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount);
}
