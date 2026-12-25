import { Outlet, useLocation } from "react-router-dom";
import { Header, TabLeiste } from "./Header";
import { Footer } from "./Footer";
import { YearBar } from "./YearBar";
import { YearUrlSync, zeigtJahr } from "@/lib/year";
import { AnsichtUrlSync } from "@/lib/teilen";
import { Zaehlung } from "./Zaehlung";
import { Stripe } from "./ui";
import betreiberzeile from "moosburg-design/bausteine/betreiberzeile.html?raw";

// Of the year routes, those with lists that can show official numbers. Nicht die
// Gesamtliste: dort stehen die Nummern immer, ein Schalter waere sinnlos.
const NUMMERN_ROUTES = ["/", "/ueberblick/", "/einzelplan/", "/bereich/", "/erkunden/einnahmen", "/erkunden/investitionen", "/erkunden/querschnitte"];

const passt = (routes: string[], pathname: string) =>
  routes.some((r) => (r === "/" ? pathname === "/" : pathname.startsWith(r)));

export function Layout() {
  const { pathname } = useLocation();
  const showYear = zeigtJahr(pathname);
  return (
    // Bottom padding below lg keeps the footer clear of the fixed tab bar.
    // overflow-x-clip: a long script word may run past a narrow screen; clip
    // (unlike hidden) creates no scroll container, so sticky bars keep working.
    <div className="min-h-screen flex flex-col overflow-x-clip pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0">
      <a href="#inhalt" className="skip-link">Zum Inhalt springen</a>
      <YearUrlSync />
      <AnsichtUrlSync />
      <Zaehlung />
      <Stripe />
      {/* Betreiberzeile aus moosburg-design: a fixed fragment from the package,
          no user input, hence set as HTML. After the skip link, above the
          sticky header. Width and inset follow the header: max-w-6xl, px-5. */}
      <div
        className="[--betreiber-breite:72rem] [--betreiber-rand:1.25rem]"
        dangerouslySetInnerHTML={{ __html: betreiberzeile }}
      />
      <Header />
      {showYear && (
        <div className="sticky top-[var(--kopf-hoehe)] z-10">
          <YearBar nummern={passt(NUMMERN_ROUTES, pathname)} />
        </div>
      )}
      <main id="inhalt" className="flex-1 mx-auto w-full max-w-6xl px-5 py-8">
        <Outlet />
      </main>
      <Footer />
      <TabLeiste />
    </div>
  );
}
