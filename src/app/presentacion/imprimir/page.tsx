import type { Metadata } from "next";

import styles from "@/components/presentation/presentation.module.css";
import { SlideSections } from "@/components/presentation/slide-views";

/**
 * Versión para imprimir de la presentación: una diapositiva 16:9 (1280 × 720 px) por página.
 * De aquí sale public/lyra-presentacion.pdf (ver scripts/generate-presentation-pdf.mjs).
 */
export const metadata: Metadata = {
  title: "Presentación LYRA · PDF",
  robots: { index: false, follow: false },
};

const printCss = `
@page { size: 1280px 720px; margin: 0; }
html, body { margin: 0 !important; padding: 0 !important; background: #0B0A10 !important; min-height: 0 !important; }
`;

export default function PresentationPrintPage() {
  return (
    <>
      <style>{printCss}</style>
      <main className={styles.printDeck}>
        <SlideSections mode="print" />
      </main>
    </>
  );
}
