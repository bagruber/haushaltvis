import { Link } from "react-router-dom";
import { usePageTitle } from "@/lib/title";
import { buerger } from "@/lib/variante";

// Rechtsseiten. Das Projekt gilt als privates, nicht-kommerzielles
// Transparenzprojekt.

export function Impressum() {
  usePageTitle("Impressum");
  return (
    <div className="space-y-4 max-w-2xl">
      <h1 className="headline text-3xl">Impressum</h1>
      <section className="space-y-1 text-ink-soft">
        <h2 className="font-display text-xl font-bold text-ink">Angaben gemäß § 5 DDG</h2>
        <p>
          Benedict Gruber
          <br />
          Moosburg a. d. Isar
        </p>
        <p>
          Kontakt:{" "}
          <a href="mailto:info@gruber.am" className="underline hover:text-ink">
            info@gruber.am
          </a>{" "}
          oder über{" "}
          <a
            href="https://github.com/bagruber/haushaltvis/issues"
            className="underline hover:text-ink"
            rel="noreferrer"
          >
            GitHub-Issues
          </a>
        </p>
      </section>
      <section className="space-y-1 text-ink-soft">
        <h2 className="font-display text-xl font-bold text-ink">Inhaltliche Verantwortung</h2>
        <p>
          Dieses Angebot ist ein privates, nicht-kommerzielles Transparenzprojekt und{" "}
          <b>keine amtliche Veröffentlichung</b> der Stadt Moosburg a. d. Isar. Maßgeblich ist
          allein der offizielle Haushaltsplan der Stadt. Details zur Datenaufbereitung auf der{" "}
          <Link to="/methodik" className="underline hover:text-ink">Methodik-Seite</Link>.
        </p>
      </section>
    </div>
  );
}

export function Datenschutz() {
  usePageTitle("Datenschutz");
  return (
    <div className="space-y-4 max-w-2xl">
      <h1 className="headline text-3xl">Datenschutzerklärung</h1>
      <section className="space-y-2 text-ink-soft">
        <h2 className="font-display text-xl font-bold text-ink">Kurzfassung</h2>
        <p>
          Diese Website setzt <b>keine Cookies</b> und bindet keine Analyse-Dienste Dritter
          ein; Kontaktformulare gibt es nicht. Unter moosburg.eu werden die Aufrufe gezählt,
          auf dem eigenen Server und ohne Cookies. Was dabei festgehalten wird, steht in der{" "}
          <a href="https://moosburg.eu/datenschutz/" className="underline hover:text-ink">
            Datenschutzerklärung von moosburg.eu
          </a>
          . Alle Inhalte (auch die
          Schriften) werden von diesem Server selbst ausgeliefert; es werden keine Inhalte von
          Drittanbietern nachgeladen.
          {!buerger && (
            <>
              {" "}Eingaben im Rechner „Wofür zahle ich?" werden ausschließlich lokal im Browser
              verarbeitet und nicht übertragen.
            </>
          )}
        </p>
      </section>
      <section className="space-y-2 text-ink-soft">
        <h2 className="font-display text-xl font-bold text-ink">Hosting</h2>
        {/* Die Bürgerversion liegt auf moosburg.eu, die Ratsversion auf GitHub
            Pages: zwei Hoster, zwei Texte. */}
        {buerger ? (
          <p>
            Die Seite liegt auf moosburg.eu. Wer sie ausliefert und was der Hoster dabei
            verarbeitet, steht in der{" "}
            <a href="https://moosburg.eu/datenschutz/" className="underline hover:text-ink">
              Datenschutzerklärung von moosburg.eu
            </a>
            .
          </p>
        ) : (
          <p>
            Die Seite wird derzeit als statische Website über <b>GitHub Pages</b> (GitHub, Inc.,
            USA) ausgeliefert. GitHub verarbeitet beim Abruf technisch notwendige Verbindungsdaten
            (insbesondere die IP-Adresse) in Server-Logs; Details in der{" "}
            <a
              href="https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement"
              className="underline hover:text-ink"
              rel="noreferrer"
            >
              Datenschutzerklärung von GitHub
            </a>
            . Der Betreiber dieser Seite hat auf diese Logs keinen Zugriff.
          </p>
        )}
      </section>
      <section className="space-y-2 text-ink-soft">
        <h2 className="font-display text-xl font-bold text-ink">Verantwortlicher & Rechte</h2>
        <p>
          Verantwortlich ist der im <Link to="/impressum" className="underline hover:text-ink">Impressum</Link>{" "}
          genannte Betreiber. Ihre Rechte auf Auskunft, Berichtigung und Löschung (Art. 15–17
          DSGVO) und wie Sie der Zählung widersprechen, stehen ebenfalls in der
          Datenschutzerklärung von moosburg.eu - bei Fragen genügt eine formlose Nachricht.
        </p>
      </section>
    </div>
  );
}

export function Barrierefreiheit() {
  usePageTitle("Barrierefreiheit");
  return (
    <div className="space-y-4 max-w-2xl">
      <h1 className="headline text-3xl">Erklärung zur Barrierefreiheit</h1>
      <p className="text-ink-soft">
        Diese Erklärung erfolgt freiwillig: Als privates Projekt unterliegt die Seite nicht der
        BayBITV - sie orientiert sich aber bewusst an deren Anforderungen (WCAG 2.1 AA /
        EN 301 549), damit einer späteren Übernahme durch die Stadt nichts im Weg steht.
      </p>
      <section className="space-y-2 text-ink-soft">
        <h2 className="font-display text-xl font-bold text-ink">Was bereits umgesetzt ist</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>Vollständige Bedienbarkeit per Tastatur, sichtbarer Fokus, Sprunglink zum Inhalt.</li>
          <li>Zu jedem Diagramm gibt es die Zahlen als aufklappbare Tabelle („Daten als Tabelle").</li>
          <li>Reduzierte Animationen, wenn das Betriebssystem dies wünscht (prefers-reduced-motion).</li>
          <li>Fachbegriffe sind mit Glossar-Erklärungen hinterlegt; Farben werden nie als einziges Unterscheidungsmerkmal genutzt (Beschriftung + Betrag stehen daneben).</li>
        </ul>
      </section>
      <section className="space-y-2 text-ink-soft">
        <h2 className="font-display text-xl font-bold text-ink">Bekannte Einschränkungen</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            Die interaktiven Diagramme (Canvas) sind für Screenreader nur eingeschränkt
            erfahrbar; die Tabellen-Alternative enthält jedoch dieselben Zahlen.
          </li>
          <li>Eine Fassung in Leichter Sprache existiert noch nicht.</li>
        </ul>
      </section>
      <section className="space-y-2 text-ink-soft">
        <h2 className="font-display text-xl font-bold text-ink">Barriere melden</h2>
        <p>
          Hinweise auf Barrieren gerne als{" "}
          <a
            href="https://github.com/bagruber/haushaltvis/issues"
            className="underline hover:text-ink"
            rel="noreferrer"
          >
            GitHub-Issue
          </a>
          {" "}- sie werden zeitnah behoben.
        </p>
      </section>
    </div>
  );
}
