import type { Metadata, Viewport } from "next";
import { Archivo, Permanent_Marker } from "next/font/google";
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
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh font-sans">
        <I18nProvider locale={locale}>
          {children}
          <Toaster position="bottom-center" />
          <RegisterServiceWorker />
        </I18nProvider>
      </body>
    </html>
  );
}
