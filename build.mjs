import * as esbuild from "esbuild";
import { mkdirSync, cpSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = __dirname;
const src = path.join(root, "src");
const dist = path.join(root, "dist");
const watch = process.argv.includes("--watch");

const cssTextPlugin = {
  name: "css-text",
  setup(build) {
    build.onLoad({ filter: /\.css$/ }, async (args) => {
      const text = readFileSync(args.path, "utf8");
      return { contents: text, loader: "text" };
    });
  },
};

async function buildOnce() {
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });

  const ctx = await esbuild.context({
    entryPoints: [path.join(src, "content", "index.ts")],
    bundle: true,
    format: "iife",
    target: "chrome110",
    minify: true,
    sourcemap: false,
    outfile: path.join(dist, "content.js"),
    plugins: [cssTextPlugin],
    define: { "process.env.NODE_ENV": '"production"' },
  });

  await ctx.rebuild();

  // Copy static assets
  cpSync(path.join(src, "manifest.json"), path.join(dist, "manifest.json"));
  if (root !== src) {
    cpSync(path.join(root, "icons"), path.join(dist, "icons"), { recursive: true });
  }

  // Inject version from package.json
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const manifest = JSON.parse(readFileSync(path.join(dist, "manifest.json"), "utf8"));
  manifest.version = pkg.version;
  writeFileSync(path.join(dist, "manifest.json"), JSON.stringify(manifest, null, 2));

  console.log("Build complete → dist/");
  if (!watch) await ctx.dispose();
}

if (watch) {
  const ctx = await esbuild.context({
    entryPoints: [path.join(src, "content", "index.ts")],
    bundle: true,
    format: "iife",
    target: "chrome110",
    minify: true,
    sourcemap: false,
    outfile: path.join(dist, "content.js"),
    plugins: [cssTextPlugin],
    define: { "process.env.NODE_ENV": '"production"' },
  });
  await ctx.watch();
  console.log("Watching for changes…");
} else {
  await buildOnce();
}
