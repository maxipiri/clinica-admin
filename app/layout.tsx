import type { Metadata, Viewport } from "next";
import { Onest, Bricolage_Grotesque } from "next/font/google";
import "./globals.css";
import { Sidebar } from "@/components/layout/Sidebar";
import { BottomNav } from "@/components/layout/BottomNav";
import { headers } from "next/headers";

// Onest para leer (texto y montos); Bricolage Grotesque para títulos y números grandes
const onest = Onest({ subsets: ["latin"], variable: "--font-onest", display: "swap" });
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });

export const metadata: Metadata = {
  title: {
    default: "Dentify Admin",
    template: "%s | Dentify Admin",
  },
  description: "Sistema de administración para clínica dental",
  applicationName: "Dentify Admin",
  appleWebApp: { capable: true, title: "Dentify", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#12305a",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const headersList = await headers();
  const pathname = headersList.get("x-pathname") ?? "";
  // En rutas de autenticación no mostramos la navegación
  const isAuthRoute = pathname.startsWith("/login");

  return (
    <html lang="es">
      <body className={`${onest.variable} ${bricolage.variable} font-sans antialiased`}>
        {isAuthRoute ? (
          // Layout limpio para auth
          <>{children}</>
        ) : (
          // Layout con navegación para el dashboard
          <div className="flex min-h-screen">
            {/* Sidebar — solo desktop */}
            <Sidebar />

            {/* Contenido principal */}
            <main className="flex-1 flex flex-col min-h-screen">
              <div className="flex-1 p-4 md:p-6 pb-20 md:pb-6">
                {children}
              </div>
            </main>

            {/* Tab bar — solo móvil */}
            <BottomNav />
          </div>
        )}
      </body>
    </html>
  );
}
