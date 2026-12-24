const host = process.env.API || "http://127.0.0.1:8123";
export default {
  devIndicators: false, compress: false,
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: "/api/:path*", destination: host + "/:path*" },
      { source: "/openapi.json", destination: host + "/openapi.json" },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

