import type { Metadata, Viewport } from "next";
import { Archivo, Permanent_Marker } from "next/font/google";
import Script from "next/script";
import { AvisoVersionNueva } from "@/components/pwa/AvisoVersionNueva";
import { RecuperacionDeploy } from "@/components/pwa/RecuperacionDeploy";
import { RegisterServiceWorker } from "@/components/pwa/RegisterServiceWorker";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider } from "@/lib/i18n/client";
import { getMessages } from "@/lib/i18n/server";
import { THEME_COLOR, THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Archivo para la interfaz; el fibrón (Permanent Marker) sólo para rótulos, el logo y lo marcado.
const sans = Archivo({ subsets: ["latin"], variable: "--font-sans-app" });
const marker = Permanent_Marker({ subsets: ["latin"], weight: "400", variable: "--font-marker-app" });

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return {
    title: { default: "The Vault", template: "%s · The Vault" },
    description: t.meta.description,
    // Instalada en iOS: pantalla completa, con su ícono (el manifest lo lee Android y escritorio).
    appleWebApp: { capable: true, title: "The Vault", statusBarStyle: "default" },
    icons: { apple: "/icons/apple-touch-icon.png" },
  };
}

// El del claro; el script del tema lo cambia por el cartón oscuro si toca.
export const viewport: Viewport = {
  themeColor: THEME_COLOR.light,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { locale } = await getMessages();
  return (
    // `data-theme` lo pone el script antes de hidratar: React no tiene que quejarse por eso.
    <html lang={locale} className={`${sans.variable} ${marker.variable}`} suppressHydrationWarning>
      <body className="min-h-dvh font-sans">
        {/* `beforeInteractive`: Next lo pone en el <head> y lo corre antes de pintar. Un <script>
            común en el layout también corre, pero React avisa que no lo ejecuta al hidratar. */}
        <Script id="vault-theme" strategy="beforeInteractive">
          {THEME_SCRIPT}
        </Script>
        <I18nProvider locale={locale}>
          <AvisoVersionNueva />
          {children}
          <RecuperacionDeploy />
          <Toaster position="bottom-center" />
          <RegisterServiceWorker />
        </I18nProvider>
      </body>
    </html>
  );
}
