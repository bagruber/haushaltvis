import { useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/EChart";
import {
  useData,
  investmentProjects,
  investmentStacked,
  latestYear,
  planJahre,
  FUNDING_LABEL,
  FUNDING_COLOR,
  type FundingKind,
  type InvestProject,
} from "@/lib/data";
import { useYearCtx } from "@/lib/year";
import { usePageTitle } from "@/lib/title";
import { AbschnittLink, Kennzahl, Loading } from "@/components/ui";
import { useTeilScroll } from "@/lib/teilen";
import { Term } from "@/components/Term";
import { Nummer, doppelte, useNummern } from "@/lib/nummern";
import { ChartTable } from "@/components/ChartTable";
import { fmtEur, fmtEurShort } from "@/lib/format";
import { jahresAchse, jahrText } from "@/lib/charts";
import { useBreit } from "@/lib/notiz";

const KINDS: FundingKind[] = ["foerderung", "beitraege", "verkauf"];
// Der Anteil der Stadt in ruhigem Dunkelgrau, das Geld von anderen in Farbe:
// Rot lag vorher über fast jedem Balken und las sich wie eine Warnung, dabei
// ist der Eigenanteil der Normalfall und die Gegenfinanzierung das Besondere.
const EIGEN_COLOR = "#55524b";
const TOP_JAHR = 14;

const sumFunding = (f: Record<FundingKind, number>) =>
  KINDS.reduce((s, k) => s + f[k], 0) + f.sonstige;

/**
 * How a given cost is covered, capped at the cost itself. Baugebiete can earn
 * more than they cost (land sales); the surplus is reported in words rather
 * than drawn as a negative stack, which would only garble the bar.
 */
function coverage(cost: number, funding: Record<FundingKind, number>) {
  const total = sumFunding(funding);
  const scale = total > cost && total > 0 ? cost / total : 1;
  const parts = Object.fromEntries(
    KINDS.map((k) => [k, funding[k] * scale]),
  ) as Record<FundingKind, number>;
  parts.sonstige = funding.sonstige * scale;
  return { parts, eigen: Math.max(0, cost - total), ueberschuss: Math.max(0, total - cost) };
}

/** "2018–2024", "seit spätestens 2016", "läuft weiter", "Daueransatz". */
function spanLabel(p: InvestProject): string {
  if (p.daueransatz) return "laufender Ansatz";
  if (p.first === p.last) return String(p.first);
  const from = p.offenAnfang ? `vor ${p.first}` : String(p.first);
  const to = p.offenEnde ? "offen" : String(p.last);
  return `${from}–${to}`;
}

export function Investitionen() {
  usePageTitle("Investitionen");
  const { teil } = useParams();
  const { data, error } = useData();
  const navigate = useNavigate();
  const { zeigen } = useNummern();
  const { year: selYear } = useYearCtx();

  const breit = useBreit();
  const view = useMemo(() => {
    if (!data) return null;
    const y = selYear ?? latestYear(data.budget);
    const projects = investmentProjects(data, y);
    // Jahre ohne Jahresabschluss: dort steht der Ansatz, überall sonst das Ergebnis.
    const offen = planJahre(data);
    const jahrOffen = offen.has(y);
    const offenText = [...offen].sort().join(" und ");
    const letztesIst = Math.max(...data.budget.meta.years.filter((yy) => !offen.has(yy)));

    const imJahr = projects.filter((p) => p.imJahr > 0).sort((a, b) => b.imJahr - a.imJahr);
    const top = imJahr.slice(0, TOP_JAHR);
    const cov = top.map((p) => coverage(p.imJahr, p.fundingImJahr));

    // Current year, stacked by how each project is paid for.
    const jahrOpt: EChartsOption = {
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        valueFormatter: (v) => (v ? fmtEur(v as number) : "-"),
      },
      legend: { bottom: 0, itemWidth: 12, itemHeight: 12 },
      grid: { left: 8, right: 24, top: 8, bottom: 56, containLabel: true },
      xAxis: { type: "value", axisLabel: { formatter: (v: number) => fmtEurShort(v) } },
      yAxis: {
        type: "category",
        inverse: true,
        data: top.map((p) => p.label),
        axisLabel: { width: 190, overflow: "truncate", fontSize: 11 },
      },
      series: [
        ...KINDS.map((k) => ({
          name: FUNDING_LABEL[k],
          type: "bar" as const,
          stack: "x",
          data: cov.map((c) => Math.round(c.parts[k])),
          itemStyle: { color: FUNDING_COLOR[k], opacity: jahrOffen ? 0.6 : 1 },
        })),
        {
          name: "Eigenanteil der Stadt",
          type: "bar" as const,
          stack: "x",
          data: cov.map((c) => Math.round(c.eigen)),
          itemStyle: { color: EIGEN_COLOR, opacity: jahrOffen ? 0.6 : 1 },
        },
      ],
    };

    // Summed per project, not on the aggregate: a Baugebiet that earns more
    // than it costs cannot pay for a school, so its surplus must not shrink the
    // city's own share elsewhere.
    const covJahr = imJahr.reduce(
      (acc, p) => {
        const c = coverage(p.imJahr, p.fundingImJahr);
        for (const k of [...KINDS, "sonstige" as const]) acc.parts[k] += c.parts[k];
        acc.eigen += c.eigen;
        return acc;
      },
      { parts: { foerderung: 0, beitraege: 0, verkauf: 0, sonstige: 0 } as Record<FundingKind, number>, eigen: 0 },
    );
    const totalJahr = imJahr.reduce((s, p) => s + p.imJahr, 0);

    const stacked = investmentStacked(data, 12);
    const stackedOpt: EChartsOption = {
      tooltip: { trigger: "axis", valueFormatter: (v) => (v ? fmtEur(v as number) : "-"), order: "valueDesc" },
      legend: { type: "scroll", bottom: 0 },
      grid: { left: 8, right: 16, top: 12, bottom: 56, containLabel: true },
      xAxis: jahresAchse(stacked.years, data.budget.meta.entwurf?.jahr, breit, { boundaryGap: false }),
      yAxis: { type: "value", axisLabel: { formatter: (v: number) => fmtEurShort(v) } },
      series: stacked.series.map((s, nr) => ({
        // Das offene Jahr ist ein Plan und kein Ergebnis: die Fläche dorthin ist hinterlegt und beschriftet.
        ...(nr === 0 && stacked.years.some((yy) => offen.has(yy))
          ? {
              markArea: {
                silent: true,
                itemStyle: { color: "rgba(28,28,28,0.06)" },
                label: { show: true, position: "insideTop" as const, color: "#55524b", fontSize: 12, formatter: "Plan" },
                data: [[
                  { xAxis: String(stacked.years.filter((yy) => offen.has(yy))[0] - 1) },
                  { xAxis: String(stacked.years[stacked.years.length - 1]) },
                ]] as [{ xAxis: string }, { xAxis: string }][],
              },
            }
          : {}),
        name: s.name,
        type: "line" as const,
        stack: "inv",
        areaStyle: { color: s.color, opacity: 0.85 },
        lineStyle: { width: 0 },
        showSymbol: false,
        itemStyle: { color: s.color },
        emphasis: { focus: "series" as const },
        // Eine gestapelte Fläche kann keinen negativen Wert tragen: sie bricht dann unter die Nulllinie durch.
        data: s.data.map((v) => Math.max(0, v)),
      })),
    };
    const stackedNegativ = stacked.series.some((s) => s.data.some((v) => v < 0));
    const stackedTotals = stacked.years.map((_, i) => stacked.series.reduce((s, x) => s + (x.data[i] ?? 0), 0));

    // Nach dem Ausgegebenen geordnet, wie die Zahl, die rechts steht. Die Projekte selbst kommen nach
    // Ausgegebenem plus Geplantem sortiert herein, damit neue Vorhaben im Balkendiagramm des Jahres oben stehen.
    const nachIst = (a: InvestProject, b: InvestProject) => b.ist - a.ist;
    const vorhaben = projects.filter((p) => !p.daueransatz).sort(nachIst).slice(0, 20);
    const dauer = projects.filter((p) => p.daueransatz).sort(nachIst);

    return {
      y, projects, imJahr, top, cov, jahrOpt, totalJahr, covJahr, stackedOpt, stackedYears: stacked.years, stackedTotals, stackedNegativ, vorhaben, dauer,
      offen, jahrOffen, offenText, letztesIst,
      dupVorhaben: doppelte(vorhaben.map((p) => p.label)),
      dupDauer: doppelte(dauer.map((p) => p.label)),
    };
  }, [data, selYear, breit]);

  const onEvents = useMemo(
    () => ({
      click: (p: unknown) => {
        const i = p as { name?: string };
        const hit = view?.top.find((x) => x.label === i.name);
        if (hit) navigate(`/einrichtung/${hit.glz}`);
      },
    }),
    [view, navigate],
  );

  useTeilScroll(teil, !!view);

  if (error) return <p className="text-red-600">Daten konnten nicht geladen werden.</p>;
  if (!view) return <Loading />;

  const { y, covJahr, totalJahr } = view;
  const gegenfinanziert = totalJahr - covJahr.eigen;

  return (
    <div className="space-y-10">
      <header className="max-w-2xl space-y-3">
        <h1 className="headline text-3xl">Investitionen</h1>
        {/* Round 1: the word "Investitionen" itself was unclear, so the page opens with what it means. */}
        <p className="text-lg">
          <Term name="investition">Investitionen</Term> sind Ausgaben für Dinge, die viele Jahre bleiben:
          Schulhäuser, Straßen, Grundstücke, Fahrzeuge.
        </p>
        <p className="text-ink-soft">
          Sie stehen im <Term name="vermoegenshaushalt">Vermögenshaushalt</Term>. Jedes Vorhaben
          erscheint hier als Ganzes, mit Laufzeit und Eigenanteil der Stadt.
        </p>
        <p className="text-ink-soft">
          Bis {view.letztesIst} stehen hier die Beträge, die laut Jahresrechnung tatsächlich
          ausgegeben wurden. Für {view.offenText} gibt es erst den Plan. Die Pläne der einzelnen Jahre
          lassen sich nicht zusammenzählen: Was in einem Jahr nicht gebaut wird, steht im nächsten
          wieder im Plan.
        </p>
      </header>

      <section className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4 border-y border-ink-line py-6">
        {[
          [`Investitionen ${y}`, fmtEurShort(totalJahr), `${view.imJahr.length} Vorhaben, ${view.jahrOffen ? "geplant" : "ausgegeben"}`],
          ["Gegenfinanziert", fmtEurShort(gegenfinanziert), `${Math.round((gegenfinanziert / (totalJahr || 1)) * 100)} % der Kosten`],
          ["Eigenanteil der Stadt", fmtEurShort(covJahr.eigen), "aus Steuern und Krediten"],
          ["Davon Förderung", fmtEurShort(covJahr.parts.foerderung), "Zuweisungen und Zuschüsse"],
        ].map(([label, value, hint]) => (
          <Kennzahl key={label} wert={value} label={`${label}, ${hint}`} className="text-2xl" />
        ))}
      </section>

      <section id="wer-bezahlt" className="scroll-mt-28 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-line pb-2">
          <h2 className="flex flex-wrap items-baseline gap-2 font-display text-2xl font-bold">
            Wer {y} bezahlt
            <AbschnittLink pfad="/erkunden/investitionen/wer-bezahlt" titel={`Wer ${y} bezahlt`} />
          </h2>
          <span className="text-xs text-ink-muted">
            {view.jahrOffen ? "Plan, das Jahr ist nicht abgeschlossen" : "Ergebnis der Jahresrechnung"} · Klick öffnet
            die Einrichtung
          </span>
        </div>
        <p className="max-w-2xl text-ink-soft">
          Jeder Balken ist ein Vorhaben, aufgeteilt nach Herkunft des Geldes: <b>Förderung</b> von
          Bund und Land, <b>Anliegerbeiträge</b> von Grundstückseigentümern, <b>Verkaufserlöse</b>{" "}
          aus Grundstücken. Der graue Teil bleibt bei der Stadt und kommt aus Steuern und Krediten.
        </p>
        <EChart
          option={view.jahrOpt}
          onEvents={onEvents}
          ariaLabel={`Investitionsvorhaben ${y}, aufgeteilt nach Finanzierungsquelle, Zahlen in der Tabelle darunter`}
          style={{ height: TOP_JAHR * 32 + 80 }}
        />
        <ChartTable
          summary="Vorhaben des Jahres als Tabelle"
          columns={["Vorhaben", "Kosten", "Förderung", "Beiträge", "Verkauf", "Eigenanteil"]}
          rows={view.top.map((p, i) => [
            p.label,
            fmtEur(p.imJahr),
            fmtEur(Math.round(view.cov[i].parts.foerderung)),
            fmtEur(Math.round(view.cov[i].parts.beitraege)),
            fmtEur(Math.round(view.cov[i].parts.verkauf)),
            fmtEur(Math.round(view.cov[i].eigen)),
          ])}
        />
      </section>

      <section id="vorhaben" className="scroll-mt-28 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-line pb-2">
          <h2 className="flex flex-wrap items-baseline gap-2 font-display text-2xl font-bold">
            Vorhaben über ihre ganze Laufzeit
            <AbschnittLink pfad="/erkunden/investitionen/vorhaben" titel={"Vorhaben über ihre ganze Laufzeit"} />
          </h2>
          <span className="text-xs text-ink-muted">tatsächlich ausgegeben, größte zuerst</span>
        </div>
        <p className="max-w-2xl text-ink-soft">
          Die Laufzeit sind die Jahre, in denen für ein Vorhaben Geld geplant oder ausgegeben wurde.
          Vorhaben am Anfang ({view.stackedYears[0]}) oder Ende (
          {view.stackedYears[view.stackedYears.length - 1]}) der Datenreihe gelten als offen.
        </p>
        <p className="max-w-2xl text-ink-soft">
          Zwei Balken je Vorhaben, im selben Maßstab: oben, was es gekostet hat, darunter, was
          andere dazu gezahlt haben. Ist der untere kürzer, trägt die Stadt den Rest; ist er länger,
          hat das Vorhaben mehr eingebracht, als es gekostet hat.
        </p>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-soft" aria-label="Legende">
          {[
            [EIGEN_COLOR, "Kosten"],
            ...KINDS.map((k) => [FUNDING_COLOR[k], FUNDING_LABEL[k]]),
          ].map(([farbe, name]) => (
            <li key={name} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: farbe }} />
              {name}
            </li>
          ))}
        </ul>
        <ul>
          {view.vorhaben.map((p) => {
            // Das Geld von anderen aus denselben abgeschlossenen Jahren wie die Kosten.
            const gedeckt = sumFunding(p.fundingIst);
            const mass = Math.max(p.ist, gedeckt, 1);
            const netto = gedeckt - p.ist;
            const breite = (betrag: number) => `${(Math.max(0, betrag) / mass) * 100}%`;
            return (
              <li key={p.glz}>
                <Link
                  to={`/einrichtung/${p.glz}`}
                  className="group block border-b border-ink-line py-3 hover:border-ink-soft transition-colors"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="flex items-baseline font-medium group-hover:text-red-600 transition-colors">
                      <Nummer wert={p.glz} sichtbar={zeigen || view.dupVorhaben.has(p.label)} />
                      {p.label}
                    </span>
                    <span className="font-display font-bold tabular-nums">
                      {fmtEur(p.ist)}{" "}
                      <span className="font-sans text-xs font-normal text-ink-muted">ausgegeben</span>
                    </span>
                  </div>
                  {(p.ist > 0 || gedeckt > 0) && (
                    <div className="mt-2 grid grid-cols-[6.5rem_1fr] items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                      <span>Kosten</span>
                      <span className="flex h-2 overflow-hidden rounded-sm bg-cream-dark">
                        <span style={{ width: breite(p.ist), background: EIGEN_COLOR }} />
                      </span>
                      <span>von anderen</span>
                      <span className="flex h-2 overflow-hidden rounded-sm bg-cream-dark">
                        {[...KINDS, "sonstige" as const].map((k) =>
                          p.fundingIst[k] > 0 ? (
                            <span key={k} style={{ width: breite(p.fundingIst[k]), background: FUNDING_COLOR[k] }} />
                          ) : null,
                        )}
                      </span>
                    </div>
                  )}
                  <div className="mt-1.5 flex flex-wrap gap-x-4 text-xs text-ink-muted">
                    <span>{spanLabel(p)}</span>
                    {p.ist > 0 && netto >= 0 && (
                      <span className="text-ink-soft">
                        trägt sich selbst, Überschuss {fmtEur(Math.round(netto))}
                      </span>
                    )}
                    {p.ist > 0 && netto < 0 && (
                      <span>
                        Eigenanteil der Stadt {fmtEur(Math.round(-netto))}
                        {gedeckt > 0 && `, ${Math.round((gedeckt / p.ist) * 100)} % von anderen bezahlt`}
                      </span>
                    )}
                    {p.ist <= 0 && gedeckt <= 0 && <span>bisher nichts ausgegeben</span>}
                    {p.plan > 0 && (
                      <span>
                        {view.offenText} geplant: {fmtEur(p.plan)}
                      </span>
                    )}
                    {p.geplant - p.ist > 100000 && p.geplant > p.ist * 1.25 && (
                      <span>in den Plänen dieser Jahre standen zusammen {fmtEur(p.geplant)}</span>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {view.dauer.length > 0 && (
        <section id="laufende-ansaetze" className="scroll-mt-28 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-line pb-2">
            <h2 className="flex flex-wrap items-baseline gap-2 font-display text-2xl font-bold">
              Einrichtungen mit Investitionen in fast jedem Jahr
              <AbschnittLink pfad="/erkunden/investitionen/laufende-ansaetze" titel={"Einrichtungen mit Investitionen in fast jedem Jahr"} />
            </h2>
            <span className="text-xs text-ink-muted">tatsächlich ausgegeben, ohne Laufzeit</span>
          </div>
          <p className="max-w-2xl text-ink-soft">
            Bei diesen Einrichtungen steht in fast jedem Jahr ein Ansatz im Vermögenshaushalt. Darin
            stecken auch große Bauprojekte, etwa am Hallenbad oder an den Schulen, zusammen mit
            Anschaffungen, Grunderwerb und Sanierungen.
          </p>
          <p className="max-w-2xl text-ink-soft">
            Der Haushalt führt sie unter der Einrichtung und nicht als eigenes Vorhaben. Anfang und
            Ende eines einzelnen Projekts lassen sich deshalb nicht ablesen, und die Liste nennt die
            Summe der Ausgaben seit {view.stackedYears[0]} statt einer Laufzeit.
          </p>
          <ul>
            {view.dauer.map((p) => (
              <li key={p.glz}>
                <Link
                  to={`/einrichtung/${p.glz}`}
                  className="group flex flex-wrap items-baseline justify-between gap-x-4 border-b border-ink-line py-2.5 hover:border-ink-soft transition-colors"
                >
                  <span className="flex items-baseline group-hover:text-red-600 transition-colors">
                    <Nummer wert={p.glz} sichtbar={zeigen || view.dupDauer.has(p.label)} />
                    {p.label}
                  </span>
                  <span className="tabular-nums text-ink-soft">
                    {fmtEur(p.ist)}{" "}
                    <span className="text-xs text-ink-muted">
                      ausgegeben seit {p.first}
                      {p.plan > 0 && `, ${view.offenText} geplant: ${fmtEur(p.plan)}`}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section id="verlauf" className="scroll-mt-28 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-line pb-2">
          <h2 className="flex flex-wrap items-baseline gap-2 font-display text-2xl font-bold">
            Investitionen über die Jahre
            <AbschnittLink pfad="/erkunden/investitionen/verlauf" titel={"Investitionen über die Jahre"} />
          </h2>
          <span className="text-xs text-ink-muted">
            Ergebnisse der Jahresrechnung, {view.offenText}: Plan · gestapelt nach Einzelplan
          </span>
        </div>
        <EChart
          option={view.stackedOpt}
          ariaLabel="Investitionen über die Jahre, gestapelt nach Einzelplan, Jahressummen in der Tabelle darunter"
          style={{ height: 380 }}
        />
        {view.stackedNegativ && (
          <p className="max-w-2xl text-sm text-ink-soft">
            Bucht eine Einrichtung in einem Jahr mehr zurück, als sie ausgibt, steht ihre Fläche
            dort bei null. Die Jahressummen in der Tabelle rechnen die Rückbuchungen ein.
          </p>
        )}
        <ChartTable
          summary="Jahressummen als Tabelle"
          columns={["Jahr", "Summe Investitionen"]}
          rows={view.stackedYears.map((yy, i) => [
            jahrText(yy, data!.budget.meta.entwurf?.jahr) + (view.offen.has(yy) ? " (Plan)" : ""),
            fmtEur(view.stackedTotals[i]),
          ])}
        />
      </section>
    </div>
  );
}
