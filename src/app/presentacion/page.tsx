import type { Metadata } from "next";

import { PresentationDeck } from "@/components/presentation/presentation-deck";
import { SlideSections } from "@/components/presentation/slide-views";

export const metadata: Metadata = {
  title: "Presentación LYRA",
  description:
    "Conoce LYRA: crea sitios, apps y juegos con IA, automatiza con Vega, tu super agente, y crece con la comunidad de partners. Descárgala en PDF.",
};

export default function PresentationPage() {
  return (
    <PresentationDeck>
      <SlideSections mode="web" />
    </PresentationDeck>
  );
}
