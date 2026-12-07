/**
 * Alltagswörter, die auf einen Eintrag zeigen, dessen Name sie nicht enthält:
 * „Eishalle“ steht im Haushalt als „Eisstadion“, „Strafzettel“ als
 * „Verkehrsüberwachung“. Schlüssel ist die Adresse des Eintrags, die Wörter
 * suchen mit wie die Stichworte einer Seite (lib/seiten.ts) und stehen nicht in
 * der Trefferzeile.
 *
 * Anders als die Synonyme in lib/data/selectors.ts, die ein Wort durch ein
 * anderes ersetzen und alles finden, was dieses enthält, zeigt ein Verweis auf
 * genau die genannten Einträge. Jede Zeile ist einzeln entschieden (Durchgang
 * Dezember 2026); ein Test prüft, dass jede Adresse im Index steht.
 */
export const VERWEISE: Record<string, string[]> = {
  // Kostenblöcke und Einnahmearten
  "/erkunden/querschnitte/personal": ["Gehalt", "Gehälter", "Lohn", "Löhne", "Mitarbeiter"],
  "/erkunden/querschnitte/strom": ["Heizung", "Gas", "Nahwärme", "Fernwärme"],
  "/erkunden/querschnitte/zuschuesse": ["Vereinsförderung"],
  "/erkunden/einnahmen/grundsteuer": ["Hebesatz", "Grundsteuer A", "Grundsteuer B"],
  "/erkunden/einnahmen/gewerbesteuer": ["Hebesatz"],
  "/erkunden/einnahmen/kita-beitraege-entgelte": ["Kita-Gebühren", "Kindergartengebühren"],
  "/erkunden/einnahmen/mieten-pachten": ["Wohnen", "Wohnungen"],

  // Einzelpläne und Bereiche
  "/einzelplan/4": ["Soziales"],
  "/bereich/11": ["Ordnungsamt"],
  "/bereich/14": ["Hochwasser"],
  "/bereich/29": ["Schulbus", "Bus"],
  "/bereich/36": ["Umwelt"],
  "/bereich/58": ["Umwelt", "Bäume", "Baum"],
  "/bereich/61": ["Bauen", "Bebauungsplan"],
  "/bereich/62": ["Bauen"],
  "/bereich/63": ["Straßenbau", "Strassenbau"],
  "/bereich/68": ["Parken"],
  "/bereich/71": ["Toilette"],
  "/bereich/79": ["Stadtmarketing", "Marketing", "Werbung", "Tourismus"],
  "/bereich/85": ["Bäume", "Baum"],
  "/bereich/91": ["Schuldenstand", "Tilgung", "Darlehen"],
  // Untergruppe 464, Tageseinrichtungen für Kinder: der genaue Ort für „Kita“.
  "/bereich/464": ["Kita", "Kindertagesstätte", "Kinderbetreuung"],

  // Einrichtungen
  "/einrichtung/1100": ["Ordnungsamt"],
  "/einrichtung/1122": ["Strafzettel", "Knöllchen", "Blitzer"],
  "/einrichtung/1141": ["Umwelt"],
  "/einrichtung/1161": ["Bürgerbüro", "Pass"],
  "/einrichtung/1491": ["Hochwasser"],
  "/einrichtung/2901": ["Schulbus", "Bus"],
  "/einrichtung/3402": ["Feste", "Stadtfest"],
  "/einrichtung/3430": ["Feste", "Stadtfest"],
  "/einrichtung/4606": ["JUZ"],
  "/einrichtung/4900": ["Umwelt"],
  "/einrichtung/5500": ["Vereinsförderung"],
  // Fußball nur bei den Plätzen des FC Moosburg und der Sammelstelle aller
  // Vereinsplätze; die Anlagen der SGM sind nicht fußballspezifisch.
  "/einrichtung/5608": ["Fußball", "Fussball"],
  "/einrichtung/5609": ["Fußball", "Fussball"],
  "/einrichtung/5614": ["Fußball", "Fussball"],
  "/einrichtung/5611": ["Skatepark", "Skateranlage"],
  "/einrichtung/5613": ["Eishalle"],
  "/einrichtung/6100": ["Bebauungsplan"],
  "/einrichtung/6308": ["Fahrrad", "Gehweg"],
  "/einrichtung/6311": ["Fahrrad"],
  "/einrichtung/6327": ["Fahrrad", "Gehweg"],
  "/einrichtung/6334": ["Westtangente"],
  "/einrichtung/6352": ["Glasfaser", "Internet"],
  "/einrichtung/6701": ["Straßenlaterne", "Strassenlaterne", "Laterne"],
  "/einrichtung/6860": ["Parken"],
  "/einrichtung/6861": ["Parken"],
  "/einrichtung/6890": ["Parken"],
  "/einrichtung/6909": ["Hochwasser"],
  "/einrichtung/7191": ["Toilette"],
  "/einrichtung/7909": ["Tourismus"],
  "/einrichtung/7910": ["Stadtmarketing", "Marketing", "Werbung"],
  // Die Einrichtung besteht aus den Photovoltaikanlagen auf städtischen Dächern.
  "/einrichtung/8100": ["Photovoltaik", "Solar", "PV-Anlage"],
  "/einrichtung/8151": ["Trinkwasser"],
  "/einrichtung/8551": ["Bäume", "Baum"],
  "/einrichtung/8852": ["Flüchtlinge"],

  // Einzelne Posten
  // Eintritt zahlt man in den Bädern und beim öffentlichen Lauf im Eisstadion.
  "/posten/5701.1161": ["Eintritt"],
  "/posten/5702.1161": ["Eintritt"],
  "/posten/5703.1161": ["Eintritt"],
  "/posten/5613.1100": ["Eintritt"],
  "/posten/9000.0812": ["Strafzettel", "Knöllchen", "Blitzer"],
  "/posten/9000.0813": ["Strafzettel", "Knöllchen", "Blitzer"],
  "/posten/2110.5274": ["Ganztag"],
  "/posten/2111.5274": ["Ganztag"],
  "/posten/2130.5274": ["Ganztag"],
  "/posten/2110.7181": ["Ganztag"],
  "/posten/2111.7181": ["Ganztag"],
};
