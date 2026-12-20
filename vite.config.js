import http from "node:http";
import { loadEnv } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import kma from "./api/kma.js";
import kim from "./api/kim.js";

function serveKma(server) {
  // Node fetch는 기본적으로 클라우드의 HTTPS 프록시를 사용하지 않는다.
  if (process.env.HTTPS_PROXY || process.env.https_proxy) http.setGlobalProxyFromEnv?.();
  const env = loadEnv(server.config.mode, server.config.envDir, "KMA_");
  process.env.KMA_SERVICE_KEY ??= env.KMA_SERVICE_KEY ?? "";
  process.env.KMA_HUB_AUTH_KEY ??= env.KMA_HUB_AUTH_KEY ?? "";
  server.middlewares.use("/api/kma", kma);
  server.middlewares.use("/api/kim", kim);
}

export default {
  plugins: [
    viteSingleFile(),
    { name: "kma", configureServer: serveKma, configurePreviewServer: serveKma },
  ],
};
