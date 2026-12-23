// Konsistenz-Tests über den echten Datenbestand (public/data): jede hier
// geprüfte Invariante ist eine Zahl, die Bürger auf der Website sehen.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Budget, Data, EntwurfDatei, Erlaeuterungen, Themes, Zwischenstand } from "./types";
import { abschnittName, factsOfYear, factsOfHhst, postenOfGlz, latestYear, mitEntwurf, jahreOhneAbschluss, nurPlanSatz } from "./core";
import type { SearchItem } from "./selectors";
import {
  bereichSeries,
  budgetYearSeries,
  einrichtungSeries,
  haushaltsvolumen,
  interneBuchungen,
  investmentProjects,
  investmentStacked,
  istOderPlan,
  planJahre,
  topMovers,
  totals,
  expenseShareByPrimaryTheme,
  netBurdenByEinzelplan,
  themeSankey,
  kameralBothSidesTree,
  adjustSeries,
  preisstand,
  preisBasis,
  preisText,
  incomeCategory,
  isInternal,
  investmentsAll,
  postenSeries,
  searchIndex,
  searchRank,
  einzelplanSections,
  untergruppen,
  mitUntergruppen,
  vergleichsStaende,
  neuesterStand,
  wechsel,
  lebenslauf,
  vorhanden,
  type YearSeries,
} from "./selectors";
import { fmtEur, fmtEurShort, fmtEurFine } from "../format";
import { doppelte } from "../nummern";
import { extremImFenster } from "../notiz";
import { kennung } from "../kennung.mjs";
import { VERWEISE } from "../suchverweise";

const read = <T>(name: string): T =>
  JSON.parse(readFileSync(resolve(__dirname, `../../../public/data/${name}`), "utf8")) as T;

/** Löschbare Datei: ihr Fehlen ist ein vorgesehener Zustand, kein Testfehler. */
const readOptional = <T>(name: string): T | null => {
  try {
    return read<T>(name);
  } catch {
    return null;
  }
};

const beschlossen = read<Budget>("budget.json");
const entwurf = readOptional<EntwurfDatei>("entwurf.json");
/** Wie die App den Bestand sieht: der Entwurf, wenn es einen gibt, als weiteres Jahr. */
const budget = mitEntwurf(beschlossen, entwurf);
const themes = read<Themes>("themes.json");
const data: Data = {
  budget,
  themes,
  events: [],
  labels: read("labels.json"),
  context: read("context.json"),
  einleitungen: {},
  glossar: {},
  aggregatoren: read("aggregatoren.json"),
  zwischenstand: readOptional<{ staende: Zwischenstand[] }>("zwischenstand.json")?.staende ?? [],
};
/** Wie die App ohne Stichtagsdatei aussieht — der Rückweg ist ein Löschen. */
const ohneZwischenstand: Data = { ...data, zwischenstand: [] };
const year = latestYear(budget);

describe("Datenintegrität", () => {
  it("jede Buchung verweist auf einen bekannten Posten", () => {
    const missing = budget.facts.filter((f) => !budget.posten[f.hhst_id]);
    expect(missing).toHaveLength(0);
  });

  it("jede Themen-Zuordnung verweist auf ein definiertes Thema", () => {
    const known = new Set(Object.keys(themes.themes));
    for (const tags of Object.values(themes.assignment)) {
      for (const t of tags) expect(known.has(t.theme), `unbekanntes Thema ${t.theme}`).toBe(true);
    }
  });
});

describe("Indexe (factsOfYear / factsOfHhst / postenOfGlz)", () => {
  it("factsOfYear partitioniert alle Buchungen exakt", () => {
    const total = budget.meta.years.reduce((s, y) => s + factsOfYear(budget, y).length, 0);
    expect(total).toBe(budget.facts.length);
  });

  it("factsOfHhst stimmt mit dem linearen Filter überein", () => {
    const sample = budget.facts[0].hhst_id;
    const linear = budget.facts.filter((f) => f.hhst_id === sample);
    expect(factsOfHhst(budget, sample)).toEqual(linear);
  });

  it("postenOfGlz liefert alle Posten einer Gliederung", () => {
    const p = Object.values(budget.posten)[0];
    const linear = Object.values(budget.posten).filter((x) => x.glz === p.glz);
    expect(postenOfGlz(budget, p.glz)).toHaveLength(linear.length);
  });
});

describe("totals", () => {
  it("entspricht der direkten Summe über alle Ansätze des Jahres", () => {
    const t = totals(budget, year);
    let e = 0;
    let a = 0;
    for (const f of budget.facts) {
      if (f.year !== year || f.ansatz == null) continue;
      if (budget.posten[f.hhst_id]?.ea === "E") e += f.ansatz;
      else a += f.ansatz;
    }
    expect(t.einnahmen).toBeCloseTo(e, 5);
    expect(t.ausgaben).toBeCloseTo(a, 5);
    expect(t.ausgaben).toBeGreaterThan(0);
  });
});

describe("expenseShareByPrimaryTheme (Wofür zahle ich?)", () => {
  it("ist eine echte Partition: Anteile summieren zu 100 %", () => {
    const shares = expenseShareByPrimaryTheme(data, year);
    const sum = shares.reduce((s, x) => s + x.share, 0);
    expect(sum).toBeGreaterThan(0.999);
    expect(sum).toBeLessThan(1.001);
  });

  it("Bereichs-Beträge eines Themas summieren zum Themen-Betrag", () => {
    for (const s of expenseShareByPrimaryTheme(data, year)) {
      const childSum = s.children.reduce((x, c) => x + c.amount, 0);
      // Rundung: ±1 € pro Kind
      expect(Math.abs(childSum - s.amount)).toBeLessThanOrEqual(s.children.length);
    }
  });
});

describe("netBurdenByEinzelplan (Wofür zahle ich?)", () => {
  // Die Fälle unten (Überschuss in 88, Zuschussbedarf in 81) sind die von 2026.
  const year = 2026;
  const anteile = netBurdenByEinzelplan(data, year);
  const kreisumlage = anteile.find((s) => /Kreisumlage/.test(s.label))!;

  /** Ausgaben und Einnahmen eines Bereichs, unabhängig vom Selektor gezählt. */
  const bereich = (ab: string) => {
    let a = 0;
    let e = 0;
    for (const f of factsOfYear(budget, year)) {
      const p = budget.posten[f.hhst_id];
      if (f.ansatz == null || !p || isInternal(p) || p.glz.slice(0, 2) !== ab) continue;
      if (p.ea === "A") a += f.ansatz;
      else e += f.ansatz;
    }
    return { a, e };
  };

  it("die Anteile ergeben zusammen 100 %", () => {
    expect(anteile.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1, 6);
  });

  // Bilanziert wurde je Einzelplan: Einzelplan 8 stand bei 8,10 €, sein Bereich
  // Strom & Wasser darin bei 50,90 €, weil Grundstücksüberschüsse ihn minderten.
  it("die Bereiche gehen im Einzelplan auf, in Euro und in Prozent", () => {
    for (const s of anteile.filter((x) => x.children.length)) {
      const betrag = s.children.reduce((x, c) => x + c.amount, 0);
      expect(Math.abs(betrag - s.amount), s.label).toBeLessThanOrEqual(s.children.length);
      expect(s.children.reduce((x, c) => x + c.share, 0), s.label).toBeCloseTo(s.share, 6);
    }
  });

  it("ein Überschuss mindert den Nachbarbereich nicht", () => {
    const { a, e } = bereich("88");
    expect(e, "Bereich 88 muss im Stichjahr Überschuss haben").toBeGreaterThan(a);
    const ep8 = anteile.find((s) => s.ep === "8")!;
    expect(ep8.children.some((c) => c.label === abschnittName(data.labels, "88"))).toBe(false);
    const wasser = bereich("81");
    expect(ep8.children.find((c) => c.label === abschnittName(data.labels, "81"))!.amount).toBe(Math.round(wasser.a - wasser.e));
  });

  it("ein weitgehend refinanzierter Bereich zählt nur mit seinem Rest", () => {
    const { a, e } = bereich("70");
    expect(e / a, "Abwasser ist weitgehend über Gebühren gedeckt").toBeGreaterThan(0.5);
    const ep7 = anteile.find((s) => s.ep === "7")!;
    const abwasser = ep7.children.find((c) => c.label === abschnittName(data.labels, "70"))!;
    expect(abwasser.amount).toBe(Math.round(a - e));
  });

  it("gedeckt ist, was von den Ausgaben nicht übrig bleibt", () => {
    for (const s of anteile) expect(s.ausgaben - s.einnahmen, s.label).toBe(s.amount);
  });

  it("die Kreisumlage steht mit ihrem vollen Ansatz als eigener Eintrag", () => {
    const ansatz = factsOfHhst(budget, "9000.8321").find((f) => f.year === year)!.ansatz!;
    expect(kreisumlage.amount).toBe(Math.round(ansatz));
    expect(kreisumlage.einnahmen).toBe(0);
    expect(kreisumlage.sonder).toBe("kreisumlage");
  });

  /** Summe der Einzelplan-9-Buchungen einer Seite, deren Gruppierung so beginnt. */
  const ep9 = (jahr: number, ea: "A" | "E", gruppe: string) => {
    let summe = 0;
    for (const f of factsOfYear(budget, jahr)) {
      const p = budget.posten[f.hhst_id];
      if (f.ansatz != null && p?.einzelplan === "9" && p.ea === ea && p.grz.startsWith(gruppe)) summe += f.ansatz;
    }
    return summe;
  };

  // Die Investition zählt schon voll, im Jahr ihrer Ausgabe. Die Tilgung zahlt nur
  // den Kredit zurück, mit dem sie bezahlt wurde, und stünde sonst doppelt darin.
  it("die Zinsen zählen, die Tilgung nicht", () => {
    expect(ep9(year, "A", "97"), "es muss eine Tilgung geben, die fehlen kann").toBeGreaterThan(0);
    const zinsen = anteile.find((s) => s.sonder === "zinsen")!;
    expect(zinsen.amount).toBe(Math.round(ep9(year, "A", "80") - ep9(year, "E", "20")));
    expect(anteile.some((s) => /Tilgung/.test(s.label))).toBe(false);
  });

  it("Zinseinnahmen mindern die Zinsen", () => {
    const einnahmen = ep9(2024, "E", "20");
    expect(einnahmen, "2024 gab es Zinseinnahmen").toBeGreaterThan(0);
    const zinsen = netBurdenByEinzelplan(data, 2024).find((s) => s.sonder === "zinsen")!;
    expect(zinsen.amount).toBe(Math.round(ep9(2024, "A", "80") - einnahmen));
  });

  it("sonst fehlt die Finanzwirtschaft: ihre Einnahmen sind das Steuergeld selbst", () => {
    expect(anteile.filter((s) => s.ep === "9").map((s) => s.sonder).sort()).toEqual(["kreisumlage", "zinsen"]);
  });

  it("jeder Eintrag hat einen eigenen Namen, die Liste schlüsselt danach", () => {
    expect(new Set(anteile.map((s) => s.label)).size).toBe(anteile.length);
  });

  it("in jedem Jahr geht die Rechnung auf", () => {
    for (const y of budget.meta.years) {
      const liste = netBurdenByEinzelplan(data, y);
      expect(liste.reduce((s, x) => s + x.share, 0), String(y)).toBeCloseTo(1, 6);
      expect(liste.some((s) => /Kreisumlage/.test(s.label)), String(y)).toBe(true);
    }
  });
});

describe("themeSankey", () => {
  const themeIds = Object.keys(themes.themes);

  it("Einnahmen + Zuschuss decken die Ausgaben (keine Lücke im Diagramm)", () => {
    for (const id of themeIds) {
      const s = themeSankey(data, id, year);
      expect(s.income + s.zuschuss).toBeGreaterThanOrEqual(s.total - 1);
    }
  });

  it("alle Links verweisen auf existierende Knoten, Navigation auf echte Gliederungen", () => {
    for (const id of themeIds) {
      const s = themeSankey(data, id, year);
      const names = new Set(s.nodes.map((n) => n.name));
      for (const l of s.links) {
        expect(names.has(l.source)).toBe(true);
        expect(names.has(l.target)).toBe(true);
        expect(l.value).toBeGreaterThanOrEqual(0);
      }
      for (const glz of Object.values(s.nav)) {
        expect(postenOfGlz(budget, glz).length).toBeGreaterThan(0);
      }
    }
  });
});

describe("kameralBothSidesTree (Erkunden)", () => {
  it("Knoten sind eindeutig und alle Links aufgelöst", () => {
    const t = kameralBothSidesTree(data, year);
    const names = t.nodes.map((n) => n.name);
    expect(new Set(names).size).toBe(names.length);
    const set = new Set(names);
    for (const l of t.links) {
      expect(set.has(l.source)).toBe(true);
      expect(set.has(l.target)).toBe(true);
    }
  });
});

describe("investmentsAll", () => {
  it("netto = brutto − Förderung, Summen konsistent", () => {
    const inv = investmentsAll(data, year);
    for (const i of inv.items) expect(i.netto).toBe(i.invest - i.foerderung);
    expect(inv.totalInvest).toBe(inv.items.reduce((s, i) => s + i.invest, 0));
  });
});

describe("postenSeries", () => {
  it("liefert je Jahr genau einen Wert (Arrays deckungsgleich mit meta.years)", () => {
    const s = postenSeries(data, budget.facts[0].hhst_id);
    expect(s.years).toEqual(budget.meta.years);
    expect(s.ansatz).toHaveLength(s.years.length);
    expect(s.ergebnis).toHaveLength(s.years.length);
  });
});

describe("adjustSeries", () => {
  const series: YearSeries = {
    years: [2020, 2021],
    ansatz: [100, 200],
    ergebnis: [null, 150],
    provisional: new Set(),
  };
  const ctx = { cpi: { "2020": 100, "2021": 110 }, population: { "2020": 10, "2021": 20 } };

  it("deflationiert auf das Basisjahr", () => {
    const r = adjustSeries(series, ctx, { real: true }, 2021);
    expect(r.ansatz[0]).toBeCloseTo(110);
    expect(r.ansatz[1]).toBeCloseTo(200);
  });

  it("teilt durch Einwohner und lässt Lücken als null", () => {
    const r = adjustSeries(series, ctx, { perCapita: true }, 2021);
    expect(r.ansatz).toEqual([10, 10]);
    expect(r.ergebnis[0]).toBeNull();
  });

  it("fehlender CPI eines Jahres ergibt null statt falscher Zahl", () => {
    const r = adjustSeries(series, { cpi: { "2021": 110 } }, { real: true }, 2021);
    expect(r.ansatz[0]).toBeNull();
  });
});

describe("preisstand: Preisniveau auch für das laufende Jahr und den Entwurf", () => {
  // 2025 abgeschlossen, 2026 läuft bis Oktober, 2027 ist der Entwurf.
  const ctx = {
    cpi: { "2025": 121.9 },
    vpi_monat: { "2024-12": 120.5, "2025-12": 122.7, "2026-01": 122.8, "2026-02": 123.1, "2026-10": 126.5 },
  };

  it("ein abgeschlossenes Jahr hat seinen Jahresdurchschnitt", () => {
    expect(preisstand(ctx, 2025)).toEqual({ wert: 121.9 });
  });

  it("das laufende Jahr rechnet mit dem Mittel seiner Monate bisher", () => {
    const p = preisstand(ctx, 2026)!;
    expect(p.wert).toBeCloseTo((122.8 + 123.1 + 126.5) / 3);
    expect(p.monate).toBe("Januar bis Oktober");
    expect(p.ersatz).toBeUndefined();
  });

  it("der Entwurf rechnet mit dem jüngsten Monat, und nur ein Jahr voraus", () => {
    expect(preisstand(ctx, 2027)).toEqual({ wert: 126.5, monate: "Oktober 2026", ersatz: true });
    expect(preisstand(ctx, 2028)).toBeNull();
  });

  it("ein Dezember allein macht keinen Jahresdurchschnitt", () => {
    expect(preisstand(ctx, 2024)).toBeNull();
  });

  it("die Ansicht steht in Preisen eines Jahres mit eigenen Monaten, nie des Entwurfs", () => {
    expect(preisBasis(ctx, 2027)).toBe(2026);
    expect(preisBasis(ctx, 2026)).toBe(2026);
    expect(preisText(ctx, 2027, 2027)).toBe("in Preisen von 2026 (Januar bis Oktober), 2027 zu Preisen vom Oktober 2026");
    expect(preisText(ctx, 2025)).toBe("in Preisen von 2025");
  });

  it("der Entwurf bekommt in der bereinigten Ansicht einen Wert", () => {
    const s: YearSeries = { years: [2025, 2026, 2027], ansatz: [100, 100, 100], ergebnis: [null, null, null], provisional: new Set() };
    const r = adjustSeries(s, ctx, { real: true }, 2026);
    expect(r.ansatz[1]).toBeCloseTo(100);
    expect(r.ansatz[2]).toBeCloseTo((100 * (122.8 + 123.1 + 126.5)) / 3 / 126.5);
  });
});

describe("incomeCategory / isInternal (Klassifikationsregeln)", () => {
  const posten = (over: Partial<Parameters<typeof incomeCategory>[0]>) => ({
    hhst_id: "x",
    einzelplan: "9",
    einzelplan_name: "",
    glz: "9000",
    grz: "0000",
    glz_text: null,
    grz_text: null,
    kontotext: null,
    ea: "E" as const,
    haushalt: "verwaltung" as const,
    ...over,
  });

  it("ordnet die großen Steuern korrekt zu", () => {
    expect(incomeCategory(posten({ grz: "0030" }))).toBe("Gewerbesteuer");
    expect(incomeCategory(posten({ grz: "0000" }))).toBe("Grundsteuer");
    expect(incomeCategory(posten({ grz: "0100" }))).toBe("Einkommensteuer-Anteil");
    expect(incomeCategory(posten({ grz: "1111" }))).toBe("Abwassergebühren");
    expect(incomeCategory(posten({ grz: "377", haushalt: "vermoegen" }))).toBe("Kreditaufnahmen");
  });

  it("erkennt interne Verrechnungen am Buchungstext", () => {
    expect(isInternal(posten({ grz_text: "Innere Verrechnung Bauhof" }))).toBe(true);
    expect(isInternal(posten({ kontotext: "Zuführung zum Vermögenshaushalt" }))).toBe(true);
    expect(isInternal(posten({ grz_text: "Personalausgaben" }))).toBe(false);
  });

  it("erkennt innere Verrechnungen an der Gruppierung, auch ohne das Wort im Text", () => {
    expect(isInternal(posten({ grz: "6792", grz_text: "Verwaltungskostenbeiträge", ea: "A" }))).toBe(true);
    expect(isInternal(posten({ grz: "1692", grz_text: "Innere Verrechnungen Verwaltungskostenbeiträge" }))).toBe(true);
    expect(isInternal(posten({ grz: "6780", grz_text: "Erstattungen an Gemeinden", ea: "A" }))).toBe(false);
  });
});

describe("Haushaltsvolumen und bereinigte Summen (Startseite)", () => {
  const jahre = beschlossen.meta.years;

  it("das Volumen ist je Haushalt auf beiden Seiten gleich hoch", () => {
    for (const y of jahre) {
      const ein = { verwaltung: 0, vermoegen: 0 };
      for (const f of factsOfYear(data.budget, y)) {
        const p = data.budget.posten[f.hhst_id];
        if (p?.ea === "E" && f.ansatz != null) ein[p.haushalt] += f.ansatz;
      }
      const aus = haushaltsvolumen(data, y);
      expect(aus.verwaltung, `Verwaltungshaushalt ${y}`).toBeCloseTo(ein.verwaltung, 0);
      expect(aus.vermoegen, `Vermögenshaushalt ${y}`).toBeCloseTo(ein.vermoegen, 0);
    }
  });

  it("die Fußnote geht auf: Volumen minus interne Buchungen sind die Ausgaben der Diagramme", () => {
    const ausgaben = budgetYearSeries(data, "A").ansatz;
    for (const y of jahre) {
      const v = haushaltsvolumen(data, y);
      const i = interneBuchungen(data, y);
      const intern = i.verrechnung + i.zufuehrung + i.ruecklagen + i.sonstige;
      const rest = v.verwaltung + v.vermoegen - intern;
      expect(Math.abs(rest - (ausgaben[data.budget.meta.years.indexOf(y)] ?? 0)), `Jahr ${y}`).toBeLessThan(5);
    }
  });

  // Was der Verwaltungshaushalt dem Vermögenshaushalt zuführt oder umgekehrt,
  // steht auf der anderen Seite in gleicher Höhe als Einnahme. Landet es unter
  // den Rücklagen, weil im Text „Sonderrücklagen“ vorkommt, geht das nicht auf.
  it("Zuführungen zwischen den Haushalten sind keine Rücklagen", () => {
    for (const y of jahre) {
      let einnahme = 0;
      for (const f of factsOfYear(data.budget, y)) {
        const p = data.budget.posten[f.hhst_id];
        if (!p || p.ea !== "E" || f.ansatz == null) continue;
        const t = `${p.grz_text ?? ""} ${p.kontotext ?? ""}`.toLowerCase();
        if (t.includes("zuführung") && /verwaltungs|vermögens/.test(t)) einnahme += f.ansatz;
      }
      // 2022 weichen beide Seiten im Plan um 100 € voneinander ab; das steht so in der Quelle.
      expect(Math.abs(interneBuchungen(data, y).zufuehrung - einnahme), `Jahr ${y}`).toBeLessThan(1000);
    }
  });

  // Ohne Internes dürfen sich Einnahmen und Ausgaben nur um das unterscheiden,
  // was in die Rücklagen geht oder aus ihnen kommt. Bleibt mehr übrig, wird
  // eine interne Buchung nur auf einer Seite erkannt.
  it("ohne Internes unterscheiden sich beide Seiten nur um Rücklagen und Reserve", () => {
    const einnahmen = budgetYearSeries(data, "E").ansatz;
    const ausgaben = budgetYearSeries(data, "A").ansatz;
    for (const y of jahre) {
      const i = data.budget.meta.years.indexOf(y);
      let ruecklagen = 0;
      for (const f of factsOfYear(data.budget, y)) {
        const p = data.budget.posten[f.hhst_id];
        if (!p || f.ansatz == null) continue;
        const t = `${p.grz_text ?? ""} ${p.kontotext ?? ""}`.toLowerCase();
        if (/rücklage|deckungsreserve|fehlbetrag|überschuss|abschlusstechni/.test(t)) {
          ruecklagen += p.ea === "A" ? f.ansatz : -f.ansatz;
        }
      }
      expect(Math.abs((einnahmen[i] ?? 0) - (ausgaben[i] ?? 0) - ruecklagen), `Jahr ${y}`).toBeLessThan(5);
    }
  });
});

describe("Investitionen: Ergebnis statt Ansatz", () => {
  const offen = planJahre(data);
  const jahr = Math.max(...beschlossen.meta.years);
  const projekte = investmentProjects(data, jahr);

  it("offen sind nur Jahre ohne Jahresabschluss", () => {
    for (const f of data.budget.facts) {
      if (f.ergebnis != null && !f.provisional) expect(offen.has(f.year), `Jahr ${f.year}`).toBe(false);
    }
    expect(offen.has(jahr)).toBe(true);
  });

  it("istOderPlan nimmt das Ergebnis, sobald das Jahr abgeschlossen ist", () => {
    const basis = { hhst_id: "x", year: 2020 };
    expect(istOderPlan({ ...basis, ansatz: 100, ergebnis: 40, provisional: false })).toBe(40);
    expect(istOderPlan({ ...basis, ansatz: 100, ergebnis: 40, provisional: true })).toBe(100);
    expect(istOderPlan({ ...basis, ansatz: 100, ergebnis: null, provisional: true })).toBe(100);
    expect(istOderPlan({ ...basis, ansatz: 100, ergebnis: 0, provisional: false })).toBe(0);
  });

  it("jedes Vorhaben: ausgegeben plus geplant ist die Summe, und die Laufzeit stimmt dazu", () => {
    for (const p of projekte) {
      expect(Math.abs(p.ist + p.plan - p.total), p.label).toBeLessThanOrEqual(2);
      expect(p.years.length, p.label).toBeGreaterThan(0);
    }
  });

  // Der Fehler, um den es ging: Am Hallenbad standen in den Plänen der Jahre
  // zusammen rund 31 Mio. €, ausgegeben wurden rund 16.
  it("das Hallenbad zählt mit dem Ausgegebenen, nicht mit der Summe der Pläne", () => {
    const bad = projekte.find((p) => p.label === "Hallenbad")!;
    expect(bad.ist).toBeLessThan(bad.geplant * 0.7);
    let ergebnis = 0;
    for (const f of data.budget.facts) {
      const p = data.budget.posten[f.hhst_id];
      if (p?.glz === bad.glz && p.ea === "A" && p.haushalt === "vermoegen" && p.grz[0] === "9" && !isInternal(p)) {
        if (f.ergebnis != null && !f.provisional) ergebnis += f.ergebnis;
      }
    }
    expect(Math.abs(bad.ist - ergebnis)).toBeLessThan(2);
  });

  it("der gestapelte Verlauf trägt in abgeschlossenen Jahren die Summe der Ergebnisse", () => {
    const st = investmentStacked(data, 12);
    for (const [i, y] of st.years.entries()) {
      if (offen.has(y)) continue;
      const summe = st.series.reduce((sum, r) => sum + (r.data[i] ?? 0), 0);
      let ergebnis = 0;
      for (const f of factsOfYear(data.budget, y)) {
        const p = data.budget.posten[f.hhst_id];
        if (p && p.ea === "A" && p.haushalt === "vermoegen" && p.grz[0] === "9" && !isInternal(p) && f.ergebnis != null) ergebnis += f.ergebnis;
      }
      // Tilgung und Rücklagen (isFinancing) zählen im Verlauf nicht mit, deshalb nur eine Obergrenze.
      expect(summe, `Jahr ${y}`).toBeLessThanOrEqual(ergebnis + 50);
      expect(summe, `Jahr ${y}`).toBeGreaterThan(0);
    }
  });
});

describe("topMovers (Das fällt auf)", () => {
  const y = Math.max(...beschlossen.meta.years);

  it("nennt keinen Posten, der neu dazukommt oder wegfällt", () => {
    const m = topMovers(data, y - 1, y, 50);
    expect(m.length).toBeGreaterThan(0);
    for (const x of m) {
      expect(x.from, x.hhst_id).toBeGreaterThan(0);
      expect(x.to, x.hhst_id).toBeGreaterThan(0);
    }
  });

  it("bleibt im gewählten Haushalt und lässt die durchlaufende Umsatzsteuer weg", () => {
    for (const x of topMovers(data, y - 1, y, 50, "verwaltung")) {
      const p = data.budget.posten[x.hhst_id];
      expect(p.haushalt).toBe("verwaltung");
      expect(p.grz_text ?? "").not.toMatch(/umsatzst|vorsteuer/i);
    }
  });
});

describe("searchRank", () => {
  const items: SearchItem[] = [
    { label: "Bildung & Schulen", art: "Bereich", route: "/a" },
    { label: "Schulden", art: "Bereich", route: "/b" },
  ];
  it("Präfix-Treffer vor Substring-Treffern", () => {
    expect(searchRank(items, "schul")[0].route).toBe("/b");
  });
  it("leere Suche liefert nichts", () => {
    expect(searchRank(items, "  ")).toEqual([]);
  });

  describe("mehrere Wörter, Erläuterungen, Suchwörter", () => {
    const posten: SearchItem[] = [
      {
        label: "Zuschüsse für lfd. Zwecke an die übrigen Bereiche",
        art: "Posten",
        ort: "Sonstige Volksbildung",
        route: "/posten/3551.7180",
        rank: 1,
        kontext: [
          { text: "Zuschüsse an Kulturvereine", zeigen: "erlaeuterung" },
          { text: "Kulturverein", zeigen: "suchwort" },
        ],
      },
      { label: "Zuschüsse für lfd. Zwecke an die übrigen Bereiche", art: "Posten", ort: "Heimat- u. sonst. Kulturpflege", route: "/posten/3400.7180", rank: 1 },
      { label: "Zuschüsse für lfd. Zwecke an die übrigen Bereiche", art: "Posten", ort: "Feuerwehr Moosburg", route: "/posten/1311.7180", rank: 1 },
      { label: "Reinigungskosten", art: "Posten", ort: "Hallenbad", route: "/posten/5702.5430", rank: 1, kontext: [{ text: "Papiertücher", zeigen: "suchwort" }] },
    ];
    const wege = (q: string) => searchRank(posten, q).map((h) => h.route);

    it("findet über die Erläuterung und sagt, warum", () => {
      const [h] = searchRank(posten, "Kulturverein");
      expect(h.route).toBe("/posten/3551.7180");
      expect(h.grund).toBe("„Zuschüsse an Kulturvereine“");
    });

    it("ein Suchwort findet, die Zeile nennt es", () => {
      expect(searchRank(posten, "papiertuch")[0].grund).toBe("Suchwort: Papiertücher");
    });

    it("mehrere Wörter: jedes muss vorkommen, der Ort zählt mit", () => {
      expect(wege("Zuschuss Kultur").sort()).toEqual(["/posten/3400.7180", "/posten/3551.7180"]);
      expect(wege("Zuschuss Feuerwehr")).toEqual(["/posten/1311.7180"]);
      expect(wege("Zuschuss Hallenbad")).toEqual([]);
    });

    it("ein einzelnes Wort sucht nicht im Ort, sonst käme jede Stelle einer Einrichtung", () => {
      expect(wege("Feuerwehr")).toEqual([]);
    });

    it("am Namen gefunden hat keinen Grund", () => {
      expect(searchRank(posten, "Reinigung")[0].grund).toBeUndefined();
    });
  });

  const index = searchIndex(data);
  it("Alltagswort findet den Amtsbegriff (Müll → Abfall)", () => {
    const hits = searchRank(index, "Müll");
    expect(hits.some((h) => /abfall/i.test(h.label))).toBe(true);
  });
  it("Gliederungsnummer findet zuerst die Einrichtung", () => {
    const glz = Object.values(budget.posten).find((p) => p.glz_text)!.glz;
    expect(searchRank(index, glz)[0].route).toBe(`/einrichtung/${glz}`);
  });
  it("volle Haushaltsstelle findet genau diesen Posten", () => {
    const p = Object.values(budget.posten).find((x) => !isInternal(x))!;
    expect(searchRank(index, p.hhst_id)[0].route).toBe(`/posten/${p.hhst_id}`);
  });
  it("gleichnamige Treffer sind an Art, Ort und Nummer unterscheidbar", () => {
    const seen = new Set<string>();
    for (const it of index) {
      const key = `${it.label}|${it.art}|${it.ort ?? ""}|${it.nummer ?? ""}`;
      expect(seen.has(key), `doppelt: ${key}`).toBe(false);
      seen.add(key);
    }
  });

  // R2.2: Die zweite Zeile folgt einer Regel statt dem Zufall der Datenquelle.
  it("jeder Treffer traegt ein Art-Wort aus dem Wortschatz", () => {
    const wortschatz = new Set(["Seite", "Kostenblock", "Einnahmeart", "Einzelplan", "Bereich", "Untergruppe", "Einrichtung", "Posten"]);
    for (const it of index) expect(wortschatz.has(it.art), `${it.label}: ${it.art}`).toBe(true);
  });

  it("jede Ebene unter dem Einzelplan nennt ihren Ort", () => {
    for (const it of index) {
      if (it.art === "Einzelplan" || it.art === "Seite") continue;
      expect(it.ort, `${it.art} ${it.label} ohne Ort`).toBeTruthy();
    }
  });

  // Die Themen-Zuordnung ist gesperrt: ein Treffer dorthin endete auf
  // „Derzeit nicht verfügbar“. Zu finden bleibt nur die Seite unter ihrem Namen.
  it("gesperrte Themen stehen nicht in den Treffern", () => {
    for (const q of ["kind", "umwelt", "soziales", "wohnen", "sicherheit"]) {
      expect(searchRank(index, q, 1000).filter((h) => h.route === "/themen"), q).toEqual([]);
    }
    expect(searchRank(index, "themen")[0].route).toBe("/themen");
  });

  // Gemeldete Suchen vom 30.11. bis 05.12.2026: „kita“ und „kind“ lieferten
  // zehn einzelne Häuser und nie den Bereich, „volksfest“ nur eine Standgebühr.
  it("der Bereich steht vor seinen Einrichtungen (kita, kind)", () => {
    for (const q of ["kita", "kind"]) {
      const hits = searchRank(index, q);
      const bereich = hits.findIndex((h) => h.route === "/bereich/46");
      const haus = hits.findIndex((h) => h.art === "Einrichtung");
      expect(bereich, q).toBeGreaterThanOrEqual(0);
      expect(bereich, q).toBeLessThan(haus);
    }
  });
  it("kita findet auch Kinderhaus und KiGa", () => {
    const routen = searchRank(index, "kita", 1000).map((h) => h.route);
    expect(routen).toContain("/einrichtung/46412");
    expect(routen).toContain("/einrichtung/46432");
  });
  // Interne Verrechnungen stehen nicht in der Suche. Ihre Suchwörter finden
  // stattdessen die Einrichtung, zu der die Stelle gehört.
  const erlaeuterungen = readOptional<Erlaeuterungen>("erlaeuterungen.json");
  const mitSuchwoertern = erlaeuterungen ? searchIndex({ ...data, erlaeuterungen }) : [];
  it.skipIf(!erlaeuterungen)("Suchwort einer internen Verrechnung findet die Einrichtung", () => {
    const spielplatz = searchRank(mitSuchwoertern, "spielplatz")[0];
    expect(spielplatz.route).toBe("/einrichtung/4605");
    expect(spielplatz.grund).toBe("Suchwort: Spielplatz");
    expect(searchRank(mitSuchwoertern, "weihnachtsmarkt")[0].route).toBe("/einrichtung/7300");
    expect(mitSuchwoertern.some((it) => it.route === "/posten/4605.6790")).toBe(false);
  });
  it.skipIf(!erlaeuterungen)("ein geerbtes Suchwort wiegt nicht mehr als am Posten: Müll zeigt zuerst die Müllabfuhr", () => {
    const hits = searchRank(mitSuchwoertern, "müll", 1000);
    const abfuhr = hits.findIndex((h) => h.art === "Posten" && /^Müllabfuhr/.test(h.label));
    const skate = hits.findIndex((h) => h.route === "/einrichtung/5611");
    expect(abfuhr).toBeGreaterThanOrEqual(0);
    expect(skate).toBeGreaterThan(abfuhr);
  });
  it("volksfest findet die Einrichtung, nicht nur einen ihrer Posten", () => {
    expect(searchRank(index, "volksfest")[0].route).toBe("/einrichtung/3430");
  });

  it("die Einrichtung steht vor ihren Posten, auch wenn beide gleich heissen", () => {
    const treffer = searchRank(index, "hallenbad");
    const einrichtung = treffer.findIndex((h) => h.art === "Einrichtung");
    const posten = treffer.findIndex((h) => h.art === "Posten");
    expect(einrichtung).toBeGreaterThanOrEqual(0);
    expect(posten === -1 || einrichtung < posten).toBe(true);
  });

  it("Posten des Vermoegenshaushalts und Einnahmen sagen das in der Zeile", () => {
    const einnahme = index.find((it) => it.art === "Posten" && it.route === "/posten/5701.1161");
    const invest = index.find((it) => it.art === "Posten" && it.route === "/posten/5701.9400");
    expect(einnahme?.ort).toMatch(/· Einnahme$/);
    expect(invest?.ort).toMatch(/· Investition$/);
  });
  it("zweistellige Nummer findet zuerst den Bereich, nicht seine Posten", () => {
    expect(searchRank(index, "21")[0].route).toBe("/bereich/21");
  });
  it("Seiten der App sind zu finden", () => {
    expect(searchRank(index, "querschnitt")[0].route).toBe("/erkunden/querschnitte");
  });
  it("der Kostenblock steht vor jedem Einzelposten", () => {
    const hits = searchRank(index, "strom");
    const block = hits.findIndex((h) => h.route === "/erkunden/querschnitte/strom");
    const posten = hits.findIndex((h) => h.route.startsWith("/posten/"));
    expect(block).toBeGreaterThanOrEqual(0);
    expect(posten === -1 || block < posten).toBe(true);
  });
  it("die Einnahmeart steht vor den Haushaltsstellen, aus denen sie besteht", () => {
    const hits = searchRank(index, "gewerbesteuer");
    expect(hits[0].art).toBe("Einnahmeart");
    expect(hits[0].route).toBe("/erkunden/einnahmen/gewerbesteuer");
    const art = searchRank(index, "einkommensteuer").findIndex((h) => h.art === "Einnahmeart");
    const posten = searchRank(index, "einkommensteuer").findIndex((h) => h.art === "Posten");
    expect(art).toBeGreaterThanOrEqual(0);
    expect(posten === -1 || art < posten).toBe(true);
  });
  // Seite, Suche und Vorschaukarte bilden die Adresse mit derselben Regel
  // (lib/kennung.mjs); zwei Arten dürfen dabei nicht zusammenfallen.
  it("jede Einnahmeart hat eine eigene Adresse, und es ist die ihrer Seite", () => {
    const arten = index.filter((it) => it.art === "Einnahmeart");
    expect(arten.length).toBeGreaterThan(10);
    expect(new Set(arten.map((a) => a.route)).size).toBe(arten.length);
    for (const a of arten) expect(a.route).toBe(`/erkunden/einnahmen/${kennung(a.label)}`);
  });
  it("jeder Bereich mit Posten steht genau einmal im Index", () => {
    const erwartet = new Set(Object.values(budget.posten).map((p) => p.glz.slice(0, 2)));
    const imIndex = index.filter((it) => it.art === "Bereich").map((it) => it.route.slice(9));
    expect(imIndex.sort()).toEqual([...erwartet].sort());
    expect(new Set(imIndex).size).toBe(imIndex.length);
  });
  it("jede Ebene des Haushalts traegt das Icon ihres Einzelplans", () => {
    for (const art of ["/einzelplan/", "/bereich/", "/einrichtung/", "/posten/"]) {
      const treffer = index.find((it) => it.route.startsWith(art))!;
      expect(treffer.icon, art).toBeTruthy();
      expect(treffer.farbe, art).toMatch(/^#/);
      expect(treffer.nummer, art).toBeTruthy();
    }
  });
  it("Seiten bleiben farblos, damit farbig 'Teil des Haushalts' heisst", () => {
    for (const it of index.filter((x) => x.art === "Seite")) {
      expect(it.farbe, it.label).toBeUndefined();
      expect(it.icon, it.label).toBeTruthy();
    }
  });
});

// Ohne die Datei gibt es nichts zu prüfen — genau das ist der Rückweg.
describe.skipIf(!data.zwischenstand.length)("Zwischenstand (Stichtag, laufendes Jahr und Vorjahr)", () => {
  /** In der Zeitreihe: je Jahr einer, alle am selben Tag im Jahr. */
  const staende = vergleichsStaende(data.zwischenstand);
  /** Der Stand des laufenden Jahres in der Zeitreihe. */
  const zs = staende.at(-1)!;
  const marke = (s: { zwischen?: { jahr: number; soll: number; ist: number }[] }, jahr = zs.jahr) =>
    s.zwischen?.find((z) => z.jahr === jahr);

  it("der jüngste Stichtag liegt im laufenden Jahr, dem ersten ohne Abschluss", () => {
    const laufend = Math.min(...planJahre(data));
    expect(zs.jahr).toBe(laufend);
    expect(data.zwischenstand.at(-1)!.jahr).toBe(laufend);
    expect(zs.stichtag.startsWith(String(zs.jahr))).toBe(true);
    for (const f of budget.facts.filter((x) => x.year === zs.jahr)) {
      expect(f.ergebnis, `${f.hhst_id} hat ein Ergebnis im laufenden Jahr`).toBe(null);
    }
  });

  // Der Vergleich trägt nur, wenn derselbe Schnitt im Jahr gemeint ist.
  it("die früheren Stichtage liegen in abgerechneten Jahren, am selben Tag im Jahr", () => {
    const jahre = staende.map((s) => s.jahr);
    expect([...jahre].sort()).toEqual(jahre);
    expect(new Set(jahre).size).toBe(jahre.length);
    for (const s of staende.slice(0, -1)) {
      expect(s.stichtag.slice(5), `${s.jahr}`).toBe(zs.stichtag.slice(5));
      expect(budget.facts.some((f) => f.year === s.jahr && f.ergebnis != null), `${s.jahr} ohne Ergebnis`).toBe(true);
    }
  });

  it("jede Stichtagszahl verweist auf einen bekannten Posten", () => {
    for (const s of data.zwischenstand) {
      for (const hhst of Object.keys(s.werte)) {
        expect(budget.posten[hhst], `unbekannte Haushaltsstelle ${hhst} (${s.jahr})`).toBeTruthy();
      }
    }
  });

  it("je Stichtag eine Marke, nach Jahr aufsteigend", () => {
    const s = bereichSeries(data, "46", "A", "verwaltung");
    expect(s.zwischen!.map((z) => z.jahr)).toEqual(staende.map((x) => x.jahr));
    for (const z of s.zwischen!) {
      expect(z.stichtag).toBe(staende.find((x) => x.jahr === z.jahr)!.stichtag);
    }
  });

  it("die Einrichtung summiert genau ihre Posten, in jedem Jahr", () => {
    for (const stand of staende) {
      const glz = Object.values(budget.posten).find(
        (p) => p.ea === "A" && p.haushalt === "verwaltung" && stand.werte[p.hhst_id]?.[0] > 0,
      )!.glz;
      const s = einrichtungSeries(data, glz, "A", "verwaltung");
      let soll = 0;
      let ist = 0;
      for (const p of Object.values(budget.posten)) {
        if (p.glz !== glz || p.ea !== "A" || p.haushalt !== "verwaltung") continue;
        soll += stand.werte[p.hhst_id]?.[0] ?? 0;
        ist += stand.werte[p.hhst_id]?.[1] ?? 0;
      }
      expect(marke(s, stand.jahr)!.soll).toBeCloseTo(soll, 2);
      expect(marke(s, stand.jahr)!.ist).toBeCloseTo(ist, 2);
    }
  });

  it("der Bereich ist die Summe seiner Einrichtungen", () => {
    const ab = "46";
    const glzs = [...new Set(Object.values(budget.posten).filter((p) => p.glz.startsWith(ab)).map((p) => p.glz))];
    const teile = glzs.map((g) => marke(einrichtungSeries(data, g, "A", "verwaltung"))?.soll ?? 0);
    const ganz = marke(bereichSeries(data, ab, "A", "verwaltung"))!;
    expect(ganz.soll).toBeCloseTo(teile.reduce((x, y) => x + y, 0), 2);
  });

  // Im Ganzen ist bezahlt weniger als gebucht. Beim einzelnen Posten gilt das
  // NICHT: 19 von 2742 liegen darüber, weil Geld auch ohne vorherige Anordnung
  // fließt (Bankgebühren im Abbuchungsverfahren, Gebühren an der Kasse). Die
  // Darstellung darf sich also nicht auf die Reihenfolge der beiden Marken
  // verlassen.
  it("im Ganzen ist bezahlt weniger als gebucht, beim einzelnen Posten nicht zwingend", () => {
    const summe = Object.values(zs.werte).reduce(
      (s, [soll, ist]) => ({ soll: s.soll + soll, ist: s.ist + ist }),
      { soll: 0, ist: 0 },
    );
    expect(summe.ist).toBeLessThan(summe.soll);
    expect(Object.values(zs.werte).some(([soll, ist]) => ist > soll)).toBe(true);
  });

  it("je Einwohner rechnen die Marken mit den Einwohnern ihres eigenen Jahres", () => {
    const s = bereichSeries(data, "46", "A", "verwaltung");
    const population = read<{ population: Record<string, number> }>("context.json").population;
    const kopf = adjustSeries(s, data.context, { perCapita: true }, zs.jahr);
    for (const stand of staende) {
      expect(marke(kopf, stand.jahr)!.soll).toBeCloseTo(marke(s, stand.jahr)!.soll / population[String(stand.jahr)], 6);
    }
  });

  it("die Zeitreihe nimmt je Jahr den Stand am gemeinsamen Tag, nicht den jüngsten", () => {
    const tage = (xs: Zwischenstand[]) => xs.map((z) => `${z.jahr} ${z.stichtag.slice(5)}`);
    const okt25 = { jahr: 2025, stichtag: "2025-10-01", quelle: "", werte: {} };
    const okt26 = { ...okt25, jahr: 2026, stichtag: "2026-10-01" };
    const nov26 = { ...okt25, jahr: 2026, stichtag: "2026-11-13" };
    expect(tage(vergleichsStaende([okt25, okt26, nov26]))).toEqual(["2025 10-01", "2026 10-01"]);
    // Gleichstand: der spätere Tag, damit ein neuer Stand die alten ablöst, sobald er zwei Jahre hat.
    expect(tage(vergleichsStaende([okt25, nov26]))).toEqual(["2026 11-13"]);
    expect(neuesterStand([okt25, okt26, nov26], 2026)).toBe(nov26);
    expect(neuesterStand([okt25, okt26, nov26], 2027)).toBeUndefined();
  });

  it("ohne Datendatei ist die Marke weg, nicht null oder 0", () => {
    expect(bereichSeries(ohneZwischenstand, "46", "A", "verwaltung").zwischen).toBeUndefined();
    expect(postenSeries(ohneZwischenstand, Object.keys(zs.werte)[0]).zwischen).toBeUndefined();
  });
});

describe.skipIf(!entwurf)("Entwurf (entwurf.json als weiteres Jahr)", () => {
  const e = entwurf!;

  it("hängt das Jahr an, öffnet aber auf dem letzten beschlossenen", () => {
    expect(budget.meta.years.at(-1)).toBe(e.jahr);
    expect(budget.meta.entwurf).toEqual({ jahr: e.jahr, stand: e.stand, quelle: e.quelle });
    expect(latestYear(budget)).toBe(latestYear(beschlossen));
    expect(latestYear(budget)).toBe(e.jahr - 1);
  });

  it("jede Zeile des Arbeitsplans wird ein Ansatz ohne Ergebnis, auch 0 €", () => {
    const fakten = factsOfYear(budget, e.jahr);
    expect(fakten.length).toBe(Object.keys(e.ansatz).length);
    expect(fakten.every((f) => f.ergebnis == null && f.provisional)).toBe(true);
    expect(fakten.some((f) => f.ansatz === 0)).toBe(true);
    for (const f of fakten) expect(budget.posten[f.hhst_id], f.hhst_id).toBeTruthy();
  });

  it("der Entwurf ist ausgeglichen: Einnahmen = Ausgaben, je Haushalt", () => {
    const t = { verwaltung: { E: 0, A: 0 }, vermoegen: { E: 0, A: 0 } };
    for (const f of factsOfYear(budget, e.jahr)) {
      const p = budget.posten[f.hhst_id];
      t[p.haushalt][p.ea] += f.ansatz ?? 0;
    }
    expect(t.verwaltung.E).toBeCloseTo(t.verwaltung.A, 2);
    expect(t.vermoegen.E).toBeCloseTo(t.vermoegen.A, 2);
  });

  it("ändert an den beschlossenen Jahren nichts", () => {
    expect(budget.facts.length - beschlossen.facts.length).toBe(Object.keys(e.ansatz).length);
    for (const [h, p] of Object.entries(beschlossen.posten)) expect(budget.posten[h]).toBe(p);
  });

  it("steht das Jahr schon in budget.json, gilt der Entwurf nicht mehr", () => {
    const spaeter = { ...beschlossen, meta: { ...beschlossen.meta, years: [...beschlossen.meta.years, e.jahr] } };
    expect(mitEntwurf(spaeter, e)).toBe(spaeter);
    expect(mitEntwurf(beschlossen, null)).toBe(beschlossen);
  });
});

describe.skipIf(!beschlossen.meta.beschluss)("Beschlossen vor dem Langexport (akdb/<Jahr>.xlsx)", () => {
  const [[j, b]] = Object.entries(beschlossen.meta.beschluss ?? { 0: null });
  const jahr = Number(j);

  it("nur der Ansatz, ohne Ergebnis, jede Zeile auch mit 0 €", () => {
    const fakten = factsOfYear(beschlossen, jahr);
    expect(fakten.length).toBeGreaterThan(0);
    expect(fakten.every((f) => f.ergebnis == null && f.provisional)).toBe(true);
    expect(fakten.some((f) => f.ansatz === 0)).toBe(true);
  });

  it("ausgeglichen: Einnahmen = Ausgaben, je Haushalt", () => {
    const t = { verwaltung: { E: 0, A: 0 }, vermoegen: { E: 0, A: 0 } };
    for (const f of factsOfYear(beschlossen, jahr)) {
      const p = beschlossen.posten[f.hhst_id];
      t[p.haushalt][p.ea] += f.ansatz ?? 0;
    }
    expect(t.verwaltung.E).toBeCloseTo(t.verwaltung.A, 2);
    expect(t.vermoegen.E).toBeCloseTo(t.vermoegen.A, 2);
  });

  it("die App öffnet darauf; das laufende Jahr davor bleibt ohne Ist", () => {
    expect(latestYear(beschlossen)).toBe(jahr);
    expect(jahreOhneAbschluss(beschlossen)).toEqual([jahr - 1, jahr]);
  });

  it("der Satz unter den Zeitreihen nennt beide Planjahre und, solange sie aussteht, die Genehmigung", () => {
    const satz = nurPlanSatz(beschlossen);
    expect(satz.startsWith(`Für ${jahr - 1} und ${jahr} nur der Plan.`)).toBe(true);
    expect(satz.includes(`${jahr} ist beschlossen, aber noch nicht genehmigt.`)).toBe(!b?.genehmigt);
    const genehmigt = { ...beschlossen, meta: { ...beschlossen.meta, beschluss: { [j]: { ...b!, genehmigt: "2027-02-01" } } } };
    expect(nurPlanSatz(genehmigt)).toBe(`Für ${jahr - 1} und ${jahr} nur der Plan.`);
  });
});

describe("neu und nicht mehr vorhanden (wechsel, lebenslauf)", () => {
  // Klein und künstlich, damit jeder Fall genau einmal vorkommt.
  const p = (h: string) => ({ ...Object.values(beschlossen.posten)[0], hhst_id: h });
  const f = (h: string, year: number, ansatz: number | null = 100) => ({ hhst_id: h, year, ansatz, ergebnis: null, provisional: false });
  const klein: Data = {
    ...data,
    budget: {
      meta: { years: [2020, 2021, 2022, 2023], sources: {} },
      posten: { A: p("A"), B: p("B"), C: p("C"), N: p("N") },
      facts: [
        f("A", 2020), f("A", 2021), f("A", 2023),
        f("B", 2021), f("B", 2022),
        f("C", 2021),
        f("N", 2020, 0), f("N", 2021, 0), f("N", 2022, 0), f("N", 2023, 0),
      ],
    },
    // C hat 2022 keine Ansatzzeile mehr, steht aber im Zwischenstand: Es gibt sie.
    zwischenstand: [{ jahr: 2022, stichtag: "2022-10-01", quelle: "", werte: { C: [5, 5] } }],
  };

  it("gegenüber dem Vorjahr: neu, weg oder nichts", () => {
    expect(wechsel(klein, "B", 2021)).toBe("neu");
    expect(wechsel(klein, "B", 2023)).toBe("weg");
    expect(wechsel(klein, "A", 2022)).toBe("weg");
    expect(wechsel(klein, "A", 2023)).toBe("neu");
    expect(wechsel(klein, "B", 2022)).toBe(null);
  });

  it("im ersten Datenjahr gibt es keinen Vergleich", () => {
    expect(wechsel(klein, "A", 2020)).toBe(null);
  });

  it("0 € ist eine ganz normale Stelle, nur die fehlende Zeile zählt", () => {
    for (const j of [2021, 2022, 2023]) expect(wechsel(klein, "N", j)).toBe(null);
    expect(lebenslauf(klein, "N")).toEqual({});
  });

  it("der Zwischenstand zählt als Zeile im Jahr", () => {
    expect(vorhanden(klein, "C", 2022)).toBe(true);
    expect(wechsel(klein, "C", 2022)).toBe(null);
    expect(wechsel(klein, "C", 2023)).toBe("weg");
  });

  it("der Lebenslauf: neu ab, wieder ab nach einer Lücke, nicht mehr vorhanden seit", () => {
    expect(lebenslauf(klein, "B")).toEqual({ neuAb: 2021, wegSeit: 2023 });
    expect(lebenslauf(klein, "A")).toEqual({ wiederAb: 2023 });
    expect(lebenslauf(klein, "C")).toEqual({ neuAb: 2021, wegSeit: 2023 });
  });

  it.skipIf(!entwurf)("im Entwurf: neu heißt Zeile im Arbeitsplan, keine im Vorjahr", () => {
    const e = entwurf!;
    for (const h of Object.keys(budget.posten)) {
      const w = wechsel(data, h, e.jahr);
      if (w === "neu") {
        expect(h in e.ansatz, h).toBe(true);
        expect(vorhanden(data, h, e.jahr - 1), h).toBe(false);
      }
      if (w === "weg") {
        expect(h in e.ansatz, h).toBe(false);
        expect(vorhanden(data, h, e.jahr - 1), h).toBe(true);
      }
    }
  });
});

describe("extremImFenster (Notizen im Diagramm)", () => {
  const years = [2019, 2020, 2021, 2022];
  it("findet Tief- und Höchstwert nur innerhalb des Fensters, Lücken zählen nicht", () => {
    expect(extremImFenster(years, [5, 3, null, 1], [2020, 2021], "min")).toBe(1);
    expect(extremImFenster(years, [5, 3, 4, 9], [2020, 2021], "max")).toBe(2);
    expect(extremImFenster(years, [5, null, null, 1], [2020, 2021], "min")).toBeNull();
  });
});

describe("doppelte (Nummern-Check)", () => {
  it("findet Bezeichnungen, die in einer Liste mehrfach vorkommen", () => {
    expect([...doppelte(["a", "b", "a", "c", "b", "a"])].sort()).toEqual(["a", "b"]);
    expect(doppelte(["a", "b"]).size).toBe(0);
  });
  it("die echten Daten haben gleichnamige Posten innerhalb einer Einrichtung", () => {
    // Genau diese Fälle bekommen ihre Nummer auch ohne Schalter angezeigt.
    const byGlz = new Map<string, string[]>();
    for (const p of Object.values(budget.posten)) {
      if (p.ea !== "A") continue;
      byGlz.set(p.glz, [...(byGlz.get(p.glz) ?? []), p.grz_text ?? p.grz]);
    }
    const betroffen = [...byGlz.values()].filter((labels) => doppelte(labels).size > 0);
    expect(betroffen.length).toBeGreaterThan(0);
  });
});

describe("format", () => {
  // fmtEur/fmtEurShort setzen bewusst geschützte Leerzeichen ( ), damit
  // Betrag und Einheit nie durch einen Zeilenumbruch getrennt werden.
  it("deutsche Zahlformate", () => {
    expect(fmtEur(1234567)).toBe("1.234.567 €");
    expect(fmtEurShort(1_200_000)).toBe("1,2 Mio. €");
    expect(fmtEurShort(340_000)).toBe("340 Tsd. €");
    expect(fmtEurFine(3.456)).toBe("3,46 €");
  });
});

describe("Querschnitte", () => {
  const agg = data.aggregatoren!;
  it("Blöcke aus dem Gruppierungsplan teilen sich keine Haushaltsstelle", () => {
    const gesehen = new Map<string, string>();
    const doppelt: string[] = [];
    for (const key of Object.keys(agg).filter((k) => agg[k].art === "struktur")) {
      for (const h of agg[key].hhst) {
        if (gesehen.has(h)) doppelt.push(`${h}: ${gesehen.get(h)} und ${key}`);
        gesehen.set(h, key);
      }
    }
    expect(doppelt).toEqual([]);
  });
  it("Energie und Wasser kommen aus dem Gruppierungsplan, nicht aus Stichwörtern", () => {
    expect(agg.strom.art).toBe("struktur");
    expect(agg.wasser.art).toBe("struktur");
    for (const h of agg.strom.hhst) expect(h.split(".")[1]).toMatch(/^(542|544|634)/);
    for (const h of agg.wasser.hhst) expect(h.split(".")[1]).toMatch(/^545/);
  });
  it("die Erstattung an die Kläranlagen GmbH ist kein Wasserverbrauch", () => {
    expect(agg.wasser.hhst).not.toContain("7000.7150");
  });
  it("Straßenbeleuchtung und Wartungsverträge sind Unterhalt, keine Energie", () => {
    expect(agg.strom.hhst.filter((h) => /\.(5133|5045)$/.test(h))).toEqual([]);
    expect(agg.gebaeude.hhst).toContain("6701.5133");
  });
  it("Umlagen sind Kreisumlage und Gewerbesteuerumlage, ohne Zinsen", () => {
    expect(agg.umlagen.hhst).toEqual(expect.arrayContaining(["9000.8321", "9000.8100"]));
    for (const h of agg.umlagen.hhst) expect(h.split(".")[1]).toMatch(/^(81|83)/);
  });
});

// Durchgang Dezember 2026: 53 Suchwort-Kandidaten, je Zeile entschieden.
describe("Suche: Verweise und kurze Wörter", () => {
  const index = searchIndex(data);
  const routen = (q: string, n = 10) => searchRank(index, q, n).map((h) => h.route);

  it("jeder Verweis zeigt auf einen Eintrag, den es gibt", () => {
    const vorhanden = new Set(index.map((it) => it.route));
    expect(Object.keys(VERWEISE).filter((r) => !vorhanden.has(r))).toEqual([]);
  });
  it("Alltagswörter finden den Eintrag, der anders heißt", () => {
    expect(routen("eishalle")[0]).toBe("/einrichtung/5613");
    expect(routen("strafzettel")[0]).toBe("/einrichtung/1122");
    expect(routen("juz")[0]).toBe("/einrichtung/4606");
    expect(routen("hebesatz")).toEqual(expect.arrayContaining(["/erkunden/einnahmen/grundsteuer", "/erkunden/einnahmen/gewerbesteuer"]));
    expect(routen("haushaltsplan")[0]).toBe("/");
    expect(routen("soziales")[0]).toBe("/einzelplan/4");
  });
  it("parken zeigt Parkplätze, Parkhaus und Tiefgaragen, nicht die Grünanlagen", () => {
    const hits = routen("parken");
    expect(hits.slice(0, 4).sort()).toEqual(["/bereich/68", "/einrichtung/6860", "/einrichtung/6861", "/einrichtung/6890"]);
    expect(hits).not.toContain("/bereich/58");
    expect(routen("parkhaus")).not.toContain("/bereich/58");
    expect(routen("parkgebühren")[0]).toMatch(/^\/posten\/68\d\d\.1192$/);
  });
  it("der Kostenblock steht vor den Einzelposten, die weiter folgen (heizung)", () => {
    const hits = searchRank(index, "heizung");
    expect(hits[0].route).toBe("/erkunden/querschnitte/strom");
    expect(hits[1].art).toBe("Posten");
  });
  it("Eintritt zeigt Bäder und Eisstadion", () => {
    expect(routen("eintritt").sort()).toEqual(["/posten/5613.1100", "/posten/5701.1161", "/posten/5702.1161", "/posten/5703.1161"]);
  });
  it("wohnen findet Mieten, Wohnungsbauförderung und den sozialen Wohnungsbau", () => {
    const hits = routen("wohnen", 20);
    expect(hits).toEqual(expect.arrayContaining(["/erkunden/einnahmen/mieten-pachten", "/bereich/62", "/einrichtung/8850", "/einrichtung/8851"]));
  });
  it("bauen findet Investitionen, Bauverwaltung und Planung", () => {
    expect(routen("bauen")).toEqual(expect.arrayContaining(["/erkunden/investitionen", "/bereich/60", "/bereich/61"]));
  });
  it("bei zwei Wörtern muss jedes passen (kita gebühren)", () => {
    expect(routen("kita gebühren")[0]).toBe("/erkunden/einnahmen/kita-beitraege-entgelte");
    expect(routen("kita gebühren", 1000)).not.toContain("/bereich/46");
  });
  it("ein einzelner Buchstabe zählt nur als ganzes Wort, zwei nur am Wortanfang", () => {
    expect(routen("grundsteuer b", 1000)).toEqual(["/erkunden/einnahmen/grundsteuer", "/posten/9000.0010"]);
    expect(routen("it")[0]).toBe("/bereich/06");
    expect(searchRank(index, "it", 1000).some((h) => /kita/i.test(h.label) && !/\bit/i.test(h.label))).toBe(false);
  });
  it("Fußball zeigt die Plätze von FC und TSV, nicht die der SGM", () => {
    // FC Moosburg hat 5608 und 5614, der TSV steht nur in den gemeinsamen
    // Plätzen 5609. Die SGM-Anlagen 5607 und 5615 sind nicht fußballspezifisch.
    const hits = routen("fußball", 1000);
    expect(hits).toEqual(expect.arrayContaining(["/einrichtung/5608", "/einrichtung/5609", "/einrichtung/5614"]));
    expect(hits.filter((r) => /\/(5607|5615)/.test(r))).toEqual([]);
  });
  it("ab drei Buchstaben wird weiter mitten im Wort gefunden", () => {
    expect(searchRank(index, "bad", 1000).some((h) => h.label === "Hallenbad")).toBe(true);
  });
});

describe("Untergruppen nach dem Gliederungsplan", () => {
  const gruppen = untergruppen(data);
  const y = latestYear(data.budget);
  const bereich = (ep: string, ab: string) => einzelplanSections(data, ep, y).find((s) => s.code === ab)!;

  it("nur amtliche Unterabschnitte mit mehr als einer Einrichtung", () => {
    expect(gruppen.get("464")?.label).toBe("Tageseinrichtungen für Kinder");
    expect(gruppen.get("460")?.label).toBe("Einrichtungen der Jugendarbeit");
    for (const [ua, g] of gruppen) {
      expect(data.labels.unterabschnitt?.[ua], ua).toBe(g.label);
      expect(g.glz.length, ua).toBeGreaterThan(1);
    }
    // 630 bis 633 sind Nummerierung der Stadt, 352 trägt nur die Bücherei.
    expect(gruppen.has("630")).toBe(false);
    expect(gruppen.has("352")).toBe(false);
  });
  it("die Summe einer Untergruppe ist die Summe ihrer Einrichtungen", () => {
    const s = bereich("4", "46");
    const zeilen = mitUntergruppen(data, s.einrichtungen);
    const kitas = zeilen.find((z) => "total" in z && z.code === "464");
    expect(kitas && "total" in kitas).toBe(true);
    if (!kitas || !("total" in kitas)) return;
    expect(kitas.einrichtungen.every((e) => e.glz.startsWith("464"))).toBe(true);
    expect(kitas.total).toBeCloseTo(kitas.einrichtungen.reduce((a, e) => a + e.value, 0), 2);
    // Nichts geht verloren, nichts steht doppelt.
    const alle = zeilen.flatMap((z) => ("total" in z ? z.einrichtungen : [z])).map((e) => e.glz);
    expect(alle.sort()).toEqual(s.einrichtungen.map((e) => e.glz).sort());
  });
  it("eine Untergruppe mit nur einer Einrichtung im Jahr steht nicht als Gruppe", () => {
    for (const year of data.budget.meta.years) {
      for (const ep of "0123456789") {
        for (const s of einzelplanSections(data, ep, year)) {
          for (const z of mitUntergruppen(data, s.einrichtungen)) {
            if ("total" in z) expect(z.einrichtungen.length, `${year} ${z.code}`).toBeGreaterThan(1);
          }
        }
      }
    }
  });
  it("ein Bereich ohne amtliche Unterabschnitte bleibt eine flache Liste", () => {
    const s = bereich("6", "63");
    expect(mitUntergruppen(data, s.einrichtungen).some((z) => "total" in z)).toBe(false);
  });
  it("die Suche findet die Untergruppe über Nummer, Namen und Alltagswort", () => {
    const index = searchIndex(data);
    const routen = (q: string) => searchRank(index, q, 10).map((h) => h.route);
    expect(routen("464")[0]).toBe("/bereich/464");
    expect(routen("tageseinrichtungen")[0]).toBe("/bereich/464");
    expect(routen("kita")).toContain("/bereich/464");
    const treffer = index.find((it) => it.route === "/bereich/464")!;
    expect(treffer.art).toBe("Untergruppe");
    expect(treffer.nummer).toBe("464x");
  });
});
