import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, FlowArrow, SquaresFour, Wrench } from "@phosphor-icons/react";
import { usePageTitle } from "@/lib/title";
import { Klecks, RoseStatus, SeitenKopf } from "@/components/ui";
import { GOLD_BASE } from "@/lib/colors";

/**
 * Eine Ansicht, die es in dieser Fassung nicht gibt. Der Text sagt, was fehlt
 * und was es stattdessen gibt, und nichts darüber, ob oder wann sie kommt:
 * „In Vorbereitung“ und „bis dahin“ wecken eine Erwartung, die niemand
 * zusagen kann (Benedict, 30.11.2026).
 */
function NichtVerfuegbar({ titel, children }: { titel: string; children: ReactNode }) {
  usePageTitle(titel);
  return (
    <div className="space-y-8">
      <SeitenKopf titel={titel} script="nicht verfügbar">
        <RoseStatus>Derzeit nicht verfügbar</RoseStatus>
      </SeitenKopf>

      <div className="max-w-2xl space-y-8">
      <div className="space-y-3 rounded-lg border border-gold-200 bg-gold-100 p-5">{children}</div>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold">Was verfügbar ist</h2>
        <p className="text-ink-soft">
          Diese Ansichten beruhen direkt auf den amtlichen Haushaltsdaten:
        </p>
        <ul>
          {([
            ["/erkunden", "Geldfluss", "Einnahmen und Ausgaben des Gesamthaushalts, bis zur einzelnen Haushaltsstelle.", FlowArrow],
            ["/erkunden/investitionen", "Investitionen", "Vorhaben des Vermögenshaushalts mit Förderung und Eigenanteil.", Wrench],
            ["/erkunden/querschnitte", "Querschnitte", "Kostenblöcke wie Personal, Bauen oder Energie über den ganzen Haushalt hinweg.", SquaresFour],
          ] as const).map(([to, title, text, icon], i) => (
            <li key={to}>
              <Link
                to={to}
                className="group grid grid-cols-[38px_1fr_18px] items-center gap-3 border-b border-ink-line py-3 hover:border-ink-soft transition-colors"
              >
                <Klecks farbe={GOLD_BASE} icon={icon} dicht variante={i} />
                <span>
                  <span className="block font-semibold group-hover:text-red-600 transition-colors">{title}</span>
                  <span className="block text-sm text-ink-muted">{text}</span>
                </span>
                <ArrowRight size={18} aria-hidden className="text-ink-muted group-hover:text-ink transition-colors" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
      </div>
    </div>
  );
}

/**
 * Die Zuordnung der Haushaltsstellen zu Themen ist ein Arbeitsentwurf und von
 * der Stadt nicht freigegeben, deshalb zeigt die App nirgends thematische
 * Summen.
 */
export function Themen() {
  return (
    <NichtVerfuegbar titel="Themen">
      <p className="text-ink-soft">
        Diese Ansicht würde den Haushalt nach Lebensbereichen wie Bildung, Mobilität oder Kultur
        bündeln statt nach kameralen Aktenzeichen.
      </p>
      <p className="text-ink-soft">
        Die Zuordnung der rund 4.300 Haushaltsstellen zu Themen ist{" "}
        <b>von der Stadt Moosburg nicht freigegeben</b>. Deshalb zeigen wir keine thematischen
        Summen, auch nicht als Vorschau.
      </p>
    </NichtVerfuegbar>
  );
}

/** Steht in der Bürgerversion an der Adresse des Rechners (routes.tsx). */
export function RechnerNichtVerfuegbar() {
  return (
    <NichtVerfuegbar titel="Wofür zahle ich?">
      <p className="text-ink-soft">
        Der Rechner, der aus Einkommensteuer und Grundsteuer einen persönlichen Beitrag zum
        Haushalt schätzt, ist derzeit nicht verfügbar.
      </p>
    </NichtVerfuegbar>
  );
}
