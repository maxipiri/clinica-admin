import type { MetadataRoute } from "next";

/** Permite instalar Dentify Admin como app (celular y PC). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Dentify Admin",
    short_name: "Dentify",
    description: "Gestión de la clínica: plata disponible, atenciones, caja y liquidaciones.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f4f7fa",
    theme_color: "#12305a",
    lang: "es-CL",
    icons: [
      { src: "/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
