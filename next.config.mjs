import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  // Los datos del CRM no se guardan en el celular: quedarían legibles después de
  // cerrar sesión, y con mala señal mostraría una lista vieja como si fuera la de hoy.
  extendDefaultRuntimeCaching: true,
  workboxOptions: {
    runtimeCaching: [
      { urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/api/"), handler: "NetworkOnly", options: { cacheName: "apis" } },
    ],
  },
});

/** @type {import('next').NextConfig} */
const nextConfig = {};

export default withPWA(nextConfig);
