import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    sveltekit({
      // A single-page app: the server answers every unknown path with index.html.
      adapter: adapter({ pages: "build", assets: "build", fallback: "index.html" }),
    }),
  ],
  // `npm run dev` talks to `deno task serve` on its default port.
  server: { proxy: { "/api": "http://127.0.0.1:8080" } },
});
