import type { MetadataRoute } from "next";

// Makes Hama installable as an app (Android/desktop "Install app", iOS "Add to Home Screen").
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Hama | هَمّة",
    short_name: "Hama",
    description: "Focus deeper, build your galaxy. ركّز أعمق، وابنِ مجرتك.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#070a14",
    theme_color: "#070a14",
    lang: "ar",
    dir: "rtl",
    categories: ["productivity", "education"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
