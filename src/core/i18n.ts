import type { Locale } from "./types";

export interface UiStrings {
  appTitle: string;
  localBadge: string;
  openPdf: string;
  sampleCompliant: string;
  sampleBroken: string;
  exportJson: string;
  exportHtml: string;
  sizeWarningTitle: string;
  sizeWarningBody: string;
  hardGuardTitle: string;
  hardGuardBody: string;
  hardGuardConfirm: string;
  hardGuardCancel: string;
  panelTagTree: string;
  panelCanvas: string;
  tabIssues: string;
  tabScreenReader: string;
  tabQuickFix: string;
  overlayReadingOrder: string;
  overlayFailBoxes: string;
  overlayContrast: string;
  filterAll: string;
  filterFail: string;
  filterWarn: string;
  filterPass: string;
  summaryPass: string;
  summaryWarn: string;
  summaryFail: string;
  summaryScore: string;
  compliantLabel: string;
  nonCompliantLabel: string;
  quickFixHeading: string;
  quickFixIntro: string;
  fieldDocTitle: string;
  fieldDisplayDocTitle: string;
  fieldLang: string;
  fieldPdfuaid: string;
  fieldAltTexts: string;
  noMissingAlt: string;
  btnApplyReaudit: string;
  btnDownloadPatched: string;
  srHeading: string;
  srIntro: string;
  srPlay: string;
  srStop: string;
  srEmpty: string;
  noTagTree: string;
  dropHint: string;
  footerLocal: string;
  footerReportBug: string;
  errorTitle: string;
  errorBody: string;
  copyErrorDetails: string;
  copied: string;
  reloadWorkbench: string;
  pageLabel: string;
  auditingStatus: string;
  contrastPending: string;
  contrastComplete: string;
  patchedBadge: string;
  diagMalformedTitle: string;
  diagEncryptedTitle: string;
  diagScannedTitle: string;
  diagQuickFixDisabled: string;
  diagRemediationLabel: string;
  highMemoryTitle: string;
  highMemoryBody: string;
  highMemoryConfirm: string;
  highMemoryCancel: string;
  metaFontEmbedding: string;
  metaToUnicode: string;
  fontInspectorHeading: string;
  fontNoneFound: string;
  fontEmbedded: string;
  fontUnembedded: string;
  fontStd14Warn: string;
  fontUnicodeOk: string;
  fontStdEncoding: string;
  fontUnicodeMissing: string;
  contrastAdvisoryLabel: string;
  skipToWorkbench: string;
  panelInspector: string;
  noMatchingIssues: string;
  issuesShownLabel: string;
  auditCompletePrefix: string;
  quickFixCompletePrefix: string;
  actionErrorPrefix: string;
  toolbarLabel: string;
  footerLabel: string;
  inspectorTabsLabel: string;
  filterSeverityLabel: string;
  sigWarningTitle: string;
  sigWarningBody: string;
  sigAcknowledge: string;
}

const EN: UiStrings = {
  appTitle: "PDF-UA X-Ray",
  localBadge: "Runs locally in browser",
  openPdf: "Open PDF",
  sampleCompliant: "Sample: Compliant PDF/UA-1",
  sampleBroken: "Sample: Broken Invoice",
  exportJson: "JSON",
  exportHtml: "HTML",
  sizeWarningTitle: "Large file warning (>50 MB)",
  sizeWarningBody:
    "This PDF exceeds 50 MB. Local browser parsing and contrast sampling may use high memory or take longer.",
  hardGuardTitle: "High memory guard (>150 MB)",
  hardGuardBody:
    "Opening this file locally may exceed browser tab memory limits. Confirm before parsing.",
  hardGuardConfirm: "Parse Anyway",
  hardGuardCancel: "Cancel",
  panelTagTree: "Structure Tag Tree",
  panelCanvas: "Preflight Canvas",
  tabIssues: "Audit Issues",
  tabScreenReader: "Screen Reader",
  tabQuickFix: "Quick-Fix",
  overlayReadingOrder: "Reading Order",
  overlayFailBoxes: "Fail Highlights",
  overlayContrast: "Sample Contrast",
  filterAll: "All",
  filterFail: "Fail",
  filterWarn: "Warn",
  filterPass: "Pass",
  summaryPass: "Pass",
  summaryWarn: "Warn",
  summaryFail: "Fail",
  summaryScore: "Score",
  compliantLabel: "PDF/UA-1 Preflight Ready",
  nonCompliantLabel: "Action Required",
  quickFixHeading: "Metadata & Alt-Text Quick-Fix",
  quickFixIntro:
    "Patch missing catalog metadata, XMP pdfuaid:part, and Figure /Alt strings locally using pdf-lib. Original bytes never leave this tab.",
  fieldDocTitle: "Document Title (/Title & dc:title)",
  fieldDisplayDocTitle: "Enable ViewerPreferences /DisplayDocTitle",
  fieldLang: "Document Language (/Lang BCP-47)",
  fieldPdfuaid: "Embed XMP pdfuaid:part = 1 identifier",
  fieldAltTexts: "Missing Figure /Alt Texts",
  noMissingAlt: "All tagged /Figure elements already contain /Alt text.",
  btnApplyReaudit: "Apply & Re-audit",
  btnDownloadPatched: "Download Patched PDF",
  srHeading: "Linear Screen-Reader Flow",
  srIntro:
    "Simulated NVDA / VoiceOver reading sequence derived from /StructTreeRoot order, headings, tables, and /Alt text.",
  srPlay: "Step Through",
  srStop: "Stop",
  srEmpty: "No tagged reading order found. Screen readers fall back to raw page stream order.",
  noTagTree: "No /StructTreeRoot found. This PDF is untagged.",
  dropHint: "Drop any local PDF onto the workbench to inspect",
  footerLocal: "Zero backend. Zero uploads. Zero telemetry.",
  footerReportBug: "Report Bug / GitHub Issues",
  errorTitle: "Workbench runtime error",
  errorBody:
    "An unexpected error interrupted inspection. Copy the diagnostic details below to report an issue.",
  copyErrorDetails: "Copy Error Details",
  copied: "Copied",
  reloadWorkbench: "Reload Workbench",
  pageLabel: "Page",
  auditingStatus: "Inspecting PDF locally...",
  contrastPending: "Contrast sampling ready",
  contrastComplete: "WCAG 2.2 AA contrast sampled",
  patchedBadge: "Patched in memory",
  diagMalformedTitle: "Malformed or unreadable PDF",
  diagEncryptedTitle: "Encrypted / password-protected PDF",
  diagScannedTitle: "Scanned / image-only PDF (OCR required)",
  diagQuickFixDisabled: "Quick-Fix disabled — structurally unsupported for in-browser patching.",
  diagRemediationLabel: "Remediation",
  highMemoryTitle: "High memory guard (>150 MB)",
  highMemoryBody:
    "Parsing this PDF locally may exceed browser tab memory limits. Confirm before loading bytes into memory.",
  highMemoryConfirm: "Parse Anyway",
  highMemoryCancel: "Cancel",
  metaFontEmbedding: "Font Embedding",
  metaToUnicode: "/ToUnicode CMap",
  fontInspectorHeading: "Font Embedding & /ToUnicode Status",
  fontNoneFound: "No font dictionaries detected in document pages.",
  fontEmbedded: "Embedded",
  fontUnembedded: "Missing",
  fontStd14Warn: "Std 14 (unembedded)",
  fontUnicodeOk: "ToUnicode",
  fontStdEncoding: "Std Encoding",
  fontUnicodeMissing: "Unmapped",
  contrastAdvisoryLabel: "Low confidence",
  skipToWorkbench: "Skip to preflight workbench",
  panelInspector: "Inspector Panel",
  noMatchingIssues: "No issues match the current filter.",
  issuesShownLabel: "matching issues",
  auditCompletePrefix: "Audit complete",
  quickFixCompletePrefix: "Quick-Fix applied and re-audited",
  actionErrorPrefix: "Error",
  toolbarLabel: "Preflight toolbar",
  footerLabel: "Workbench status",
  inspectorTabsLabel: "Inspector views",
  filterSeverityLabel: "Filter by severity",
  sigWarningTitle: "Digital signature detected",
  sigWarningBody:
    "Re-saving this PDF in the browser rewrites the file structure and invalidates existing digital signatures. Remediate accessibility before signing whenever possible.",
  sigAcknowledge: "I understand saving a patched copy will break existing signatures",
};

const DE: UiStrings = {
  ...EN,
  localBadge: "Läuft lokal im Browser",
  openPdf: "PDF öffnen",
  sampleCompliant: "Beispiel: Konformes PDF/UA-1",
  sampleBroken: "Beispiel: Fehlerhafte Rechnung",
  sizeWarningTitle: "Warnung: Große Datei (>50 MB)",
  sizeWarningBody:
    "Diese PDF ist größer als 50 MB. Die lokale Analyse im Browser kann mehr Speicher oder Zeit benötigen.",
  panelTagTree: "Struktur-Tag-Baum",
  panelCanvas: "Preflight-Ansicht",
  tabIssues: "Prüfergebnisse",
  tabScreenReader: "Screenreader",
  tabQuickFix: "Schnellkorrektur",
  overlayReadingOrder: "Lesereihenfolge",
  overlayFailBoxes: "Fehlerrahmen",
  overlayContrast: "Kontrast prüfen",
  filterAll: "Alle",
  filterFail: "Fehler",
  filterWarn: "Warnung",
  filterPass: "OK",
  summaryPass: "OK",
  summaryWarn: "Warnung",
  summaryFail: "Fehler",
  summaryScore: "Score",
  compliantLabel: "PDF/UA-1 Preflight bereit",
  nonCompliantLabel: "Korrektur erforderlich",
  quickFixHeading: "Metadaten & Alt-Text Schnellkorrektur",
  quickFixIntro:
    "Korrigieren Sie fehlende Metadaten, XMP pdfuaid:part und /Alt-Texte lokal mit pdf-lib. Keine Datei verlässt diesen Tab.",
  fieldDocTitle: "Dokumenttitel (/Title & dc:title)",
  fieldDisplayDocTitle: "ViewerPreferences /DisplayDocTitle aktivieren",
  fieldLang: "Dokumentsprache (/Lang BCP-47)",
  fieldPdfuaid: "XMP pdfuaid:part = 1 einbetten",
  fieldAltTexts: "Fehlende /Alt-Texte für Abbildungen",
  noMissingAlt: "Alle /Figure-Elemente haben bereits einen /Alt-Text.",
  btnApplyReaudit: "Anwenden & neu prüfen",
  btnDownloadPatched: "Korrigierte PDF laden",
  srHeading: "Lineare Screenreader-Ausgabe",
  srIntro:
    "Simulierte NVDA-/VoiceOver-Reihenfolge aus /StructTreeRoot, Überschriften, Tabellen und /Alt-Texten.",
  srPlay: "Durchlaufen",
  srStop: "Stopp",
  footerLocal: "Kein Backend. Keine Uploads. Keine Telemetrie.",
  footerReportBug: "Fehler melden / GitHub Issues",
  copyErrorDetails: "Fehlerdetails kopieren",
  copied: "Kopiert",
  pageLabel: "Seite",
  patchedBadge: "Lokal gepatcht",
  diagMalformedTitle: "Beschädigte oder unlesbare PDF-Datei",
  diagEncryptedTitle: "Verschlüsselte / passwortgeschützte PDF-Datei",
  diagScannedTitle: "Gescannte / reine Bild-PDF (OCR erforderlich)",
  diagQuickFixDisabled: "Schnellkorrektur deaktiviert — strukturell nicht im Browser patchbar.",
  diagRemediationLabel: "Abhilfe",
  highMemoryTitle: "Speicherschutz (>150 MB)",
  highMemoryBody:
    "Das lokale Laden kann das Browser-Speicherlimit überschreiten. Bitte vor dem Analysieren bestätigen.",
  highMemoryConfirm: "Trotzdem analysieren",
  highMemoryCancel: "Abbrechen",
  metaFontEmbedding: "Schrifteinbettung",
  metaToUnicode: "/ToUnicode-CMap",
  fontInspectorHeading: "Schrifteinbettung & /ToUnicode-Status",
  fontNoneFound: "Keine Schrift-Dictionaries auf den Seiten gefunden.",
  fontEmbedded: "Eingebettet",
  fontUnembedded: "Fehlt",
  fontStd14Warn: "Std 14 (nicht eingebettet)",
  fontUnicodeOk: "ToUnicode",
  fontStdEncoding: "Std-Kodierung",
  fontUnicodeMissing: "Nicht zugeordnet",
  contrastAdvisoryLabel: "Geringe Sicherheit",
  skipToWorkbench: "Direkt zum Preflight-Arbeitsbereich",
  panelInspector: "Inspektor-Panel",
  noMatchingIssues: "Keine Prüfergebnisse entsprechen dem aktuellen Filter.",
  issuesShownLabel: "passende Ergebnisse",
  auditCompletePrefix: "Prüfung abgeschlossen",
  quickFixCompletePrefix: "Schnellkorrektur angewendet und neu geprüft",
  actionErrorPrefix: "Fehler",
  toolbarLabel: "Preflight-Werkzeugleiste",
  footerLabel: "Arbeitsbereich-Status",
  inspectorTabsLabel: "Inspektor-Ansichten",
  filterSeverityLabel: "Nach Schweregrad filtern",
  sigWarningTitle: "Digitale Signatur erkannt",
  sigWarningBody:
    "Das erneute Speichern im Browser schreibt die Dateistruktur neu und macht bestehende digitale Signaturen ungültig.",
  sigAcknowledge: "Mir ist bewusst, dass gespeicherte Kopien bestehende Signaturen ungültig machen",
};

const FR: UiStrings = {
  ...EN,
  localBadge: "Exécuté localement dans le navigateur",
  openPdf: "Ouvrir un PDF",
  sampleCompliant: "Exemple : PDF/UA-1 conforme",
  sampleBroken: "Exemple : Facture non conforme",
  sizeWarningTitle: "Fichier volumineux (>50 Mo)",
  sizeWarningBody:
    "Ce PDF dépasse 50 Mo. L’analyse locale et le contrôle de contraste peuvent consommer plus de mémoire.",
  panelTagTree: "Arbre des balises",
  panelCanvas: "Aperçu prépresse",
  tabIssues: "Anomalies",
  tabScreenReader: "Lecteur d’écran",
  tabQuickFix: "Correction rapide",
  overlayReadingOrder: "Ordre de lecture",
  overlayFailBoxes: "Surligner erreurs",
  overlayContrast: "Échantillonner contraste",
  filterAll: "Tout",
  filterFail: "Échec",
  filterWarn: "Alerte",
  filterPass: "Valide",
  summaryPass: "Valide",
  summaryWarn: "Alerte",
  summaryFail: "Échec",
  summaryScore: "Score",
  compliantLabel: "Conforme préflight PDF/UA-1",
  nonCompliantLabel: "Correction requise",
  quickFixHeading: "Correction rapide métadonnées & Alt",
  quickFixIntro:
    "Corrigez localement les métadonnées, XMP pdfuaid:part et les textes /Alt avec pdf-lib. Aucun envoi réseau.",
  fieldDocTitle: "Titre du document (/Title & dc:title)",
  fieldDisplayDocTitle: "Activer ViewerPreferences /DisplayDocTitle",
  fieldLang: "Langue du document (/Lang BCP-47)",
  fieldPdfuaid: "Intégrer XMP pdfuaid:part = 1",
  fieldAltTexts: "Textes /Alt manquants sur /Figure",
  noMissingAlt: "Tous les éléments /Figure disposent déjà d’un texte /Alt.",
  btnApplyReaudit: "Appliquer et ré-auditer",
  btnDownloadPatched: "Télécharger PDF corrigé",
  srHeading: "Flux linéaire lecteur d’écran",
  srIntro:
    "Simulation NVDA / VoiceOver basée sur /StructTreeRoot, titres, tableaux et textes /Alt.",
  srPlay: "Parcourir",
  srStop: "Arrêter",
  footerLocal: "Sans serveur. Sans téléversement. Sans télémétrie.",
  footerReportBug: "Signaler un bug / GitHub Issues",
  copyErrorDetails: "Copier les détails d’erreur",
  copied: "Copié",
  pageLabel: "Page",
  patchedBadge: "Corrigé en mémoire",
  diagMalformedTitle: "PDF corrompu ou illisible",
  diagEncryptedTitle: "PDF chiffré / protégé par mot de passe",
  diagScannedTitle: "PDF numérisé / image uniquement (OCR requis)",
  diagQuickFixDisabled: "Correction rapide désactivée — non pris en charge structurellement.",
  diagRemediationLabel: "Solution",
  highMemoryTitle: "Garde-fou mémoire (>150 Mo)",
  highMemoryBody:
    "L’analyse locale peut dépasser la mémoire disponible de l’onglet. Confirmez avant le chargement.",
  highMemoryConfirm: "Analyser quand même",
  highMemoryCancel: "Annuler",
  metaFontEmbedding: "Incorporation polices",
  metaToUnicode: "CMap /ToUnicode",
  fontInspectorHeading: "Incorporation des polices & /ToUnicode",
  fontNoneFound: "Aucun dictionnaire de police détecté sur les pages.",
  fontEmbedded: "Incorporée",
  fontUnembedded: "Absente",
  fontStd14Warn: "Std 14 (non incorp.)",
  fontUnicodeOk: "ToUnicode",
  fontStdEncoding: "Encodage Std",
  fontUnicodeMissing: "Non mappée",
  contrastAdvisoryLabel: "Fiabilité faible",
  skipToWorkbench: "Aller à l’espace de préflight",
  panelInspector: "Panneau d’inspection",
  noMatchingIssues: "Aucune anomalie ne correspond au filtre actuel.",
  issuesShownLabel: "anomalies correspondantes",
  auditCompletePrefix: "Audit terminé",
  quickFixCompletePrefix: "Correction rapide appliquée et ré-auditée",
  actionErrorPrefix: "Erreur",
  toolbarLabel: "Barre d’outils préflight",
  footerLabel: "État de l’espace de travail",
  inspectorTabsLabel: "Vues d’inspection",
  filterSeverityLabel: "Filtrer par sévérité",
  sigWarningTitle: "Signature numérique détectée",
  sigWarningBody:
    "Réenregistrer ce PDF dans le navigateur réécrit la structure du fichier et invalide les signatures numériques existantes.",
  sigAcknowledge: "Je comprends que l’export annulera les signatures existantes",
};

const ES: UiStrings = {
  ...EN,
  localBadge: "Se ejecuta localmente en el navegador",
  openPdf: "Abrir PDF",
  sampleCompliant: "Ejemplo: PDF/UA-1 conforme",
  sampleBroken: "Ejemplo: Factura con errores",
  sizeWarningTitle: "Archivo grande (>50 MB)",
  sizeWarningBody:
    "Este PDF supera los 50 MB. El análisis local puede usar más memoria o tardar más tiempo.",
  panelTagTree: "Árbol de etiquetas",
  panelCanvas: "Lienzo de preimpresión",
  tabIssues: "Incidencias",
  tabScreenReader: "Lector de pantalla",
  tabQuickFix: "Corrección rápida",
  overlayReadingOrder: "Orden de lectura",
  overlayFailBoxes: "Resaltar fallos",
  overlayContrast: "Muestrear contraste",
  filterAll: "Todo",
  filterFail: "Fallo",
  filterWarn: "Aviso",
  filterPass: "OK",
  summaryPass: "OK",
  summaryWarn: "Aviso",
  summaryFail: "Fallo",
  summaryScore: "Punt.",
  compliantLabel: "Preflight PDF/UA-1 conforme",
  nonCompliantLabel: "Acción requerida",
  quickFixHeading: "Corrección rápida de metadatos y Alt",
  quickFixIntro:
    "Edite localmente metadatos, XMP pdfuaid:part y textos /Alt con pdf-lib. Ningún dato sale de esta pestaña.",
  fieldDocTitle: "Título del documento (/Title & dc:title)",
  fieldDisplayDocTitle: "Activar ViewerPreferences /DisplayDocTitle",
  fieldLang: "Idioma del documento (/Lang BCP-47)",
  fieldPdfuaid: "Incrustar XMP pdfuaid:part = 1",
  fieldAltTexts: "Textos /Alt faltantes en /Figure",
  noMissingAlt: "Todos los elementos /Figure ya tienen texto /Alt.",
  btnApplyReaudit: "Aplicar y re-auditar",
  btnDownloadPatched: "Descargar PDF corregido",
  srHeading: "Flujo lineal del lector de pantalla",
  srIntro:
    "Simulación NVDA / VoiceOver basada en /StructTreeRoot, encabezados, tablas y textos /Alt.",
  srPlay: "Recorrer",
  srStop: "Detener",
  footerLocal: "Sin servidor. Sin subidas. Sin telemetría.",
  footerReportBug: "Reportar error / GitHub Issues",
  copyErrorDetails: "Copiar detalles del error",
  copied: "Copiado",
  pageLabel: "Página",
  patchedBadge: "Parcheado en memoria",
  diagMalformedTitle: "PDF dañado o ilegible",
  diagEncryptedTitle: "PDF cifrado / protegido con contraseña",
  diagScannedTitle: "PDF escaneado / solo imagen (OCR requerido)",
  diagQuickFixDisabled: "Corrección rápida deshabilitada — no compatible estructuralmente.",
  diagRemediationLabel: "Remediación",
  highMemoryTitle: "Protección de memoria (>150 MB)",
  highMemoryBody:
    "Analizar este archivo localmente puede superar la memoria de la pestaña. Confirme antes de cargarlo.",
  highMemoryConfirm: "Analizar igualmente",
  highMemoryCancel: "Cancelar",
  metaFontEmbedding: "Incrustación fuentes",
  metaToUnicode: "CMap /ToUnicode",
  fontInspectorHeading: "Incrustación de fuentes y /ToUnicode",
  fontNoneFound: "No se detectaron diccionarios de fuentes en las páginas.",
  fontEmbedded: "Incrustada",
  fontUnembedded: "Falta",
  fontStd14Warn: "Std 14 (no incrust.)",
  fontUnicodeOk: "ToUnicode",
  fontStdEncoding: "Codif. Std",
  fontUnicodeMissing: "Sin mapa",
  contrastAdvisoryLabel: "Confianza baja",
  skipToWorkbench: "Ir al espacio de preflight",
  panelInspector: "Panel de inspección",
  noMatchingIssues: "Ninguna incidencia coincide con el filtro actual.",
  issuesShownLabel: "incidencias coincidentes",
  auditCompletePrefix: "Auditoría completada",
  quickFixCompletePrefix: "Corrección rápida aplicada y re-auditada",
  actionErrorPrefix: "Error",
  toolbarLabel: "Barra de herramientas de preflight",
  footerLabel: "Estado del espacio de trabajo",
  inspectorTabsLabel: "Vistas de inspección",
  filterSeverityLabel: "Filtrar por severidad",
  sigWarningTitle: "Firma digital detectada",
  sigWarningBody:
    "Volver a guardar este PDF en el navegador reescribe la estructura del archivo e invalida las firmas digitales existentes.",
  sigAcknowledge: "Entiendo que guardar una copia romperá las firmas existentes",
};

export const UI_STRINGS: Record<Locale, UiStrings> = {
  EN,
  DE,
  FR,
  ES,
};

export const LOCALES: Locale[] = ["EN", "DE", "FR", "ES"];
