import { useEffect } from "react";
import { useLocation } from "react-router-dom";

declare global {
  interface Window {
    zaehl?: ((pfad: string) => void) & {
      melde?: (
        was: "nf" | "fehler" | "suche",
        angaben?: { m?: string; q?: string; n?: number },
      ) => void;
    };
  }
}

/**
 * Meldet jeden Routenwechsel an die Zählung von moosburg.eu (/assets/zaehler.js,
 * eingebunden in index.html).
 *
 * Der Pfad kommt aus `window.location` und nicht aus dem Router: der kennt ihn
 * ohne die base, die Zählung erwartet den Pfad, den der Server gesehen hätte.
 * Auf GitHub Pages gibt es `window.zaehl` nicht, dann passiert nichts.
 *
 * Ohne Einwilligungsbanner geht das nur, weil die Zählung keine Sitzung
 * wiedererkennt. Deshalb nie eine Sitzungs-ID in sessionStorage oder
 * localStorage nachrüsten.
 */
export function Zaehlung() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.zaehl?.(window.location.pathname);
  }, [pathname]);
  return null;
}

/**
 * Steht, wo die App eine Adresse nicht kennt. Der Server liefert ihr jede
 * Adresse mit 200 aus, nur sie selbst weiß, dass es die Seite nicht gibt.
 */
export function NichtGefunden() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.zaehl?.melde?.("nf");
  }, [pathname]);
  return null;
}
