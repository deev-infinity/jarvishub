import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const esbuild = require(path.join(rootDir, "node_modules", "esbuild"));

const distDir = path.join(__dirname, "dist");
const publicDir = path.join(__dirname, "public");
const iconsDestDir = path.join(distDir, "icons");
const iconsSrcDir = path.join(rootDir, "src-tauri", "icons");

const tscBin = path.join(
  rootDir,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "tsc.cmd" : "tsc"
);

execFileSync(tscBin, ["-p", path.join(__dirname, "tsconfig.json"), "--noEmit"], {
  stdio: "inherit",
});

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(iconsDestDir, { recursive: true });

for (const file of fs.readdirSync(publicDir)) {
  fs.copyFileSync(path.join(publicDir, file), path.join(distDir, file));
}

const iconMap = [
  ["32x32.png", "icon-32.png"],
  ["64x64.png", "icon-64.png"],
  ["128x128.png", "icon-128.png"],
];
for (const [srcName, dstName] of iconMap) {
  const srcPath = path.join(iconsSrcDir, srcName);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(iconsDestDir, dstName));
  }
}

await esbuild.build({
  entryPoints: [
    path.join(__dirname, "src", "background.ts"),
    path.join(__dirname, "src", "newtab.ts"),
    path.join(__dirname, "src", "popup.ts"),
    path.join(__dirname, "src", "sidepanel.ts"),
  ],
  outdir: distDir,
  bundle: true,
  format: "esm",
  target: ["chrome116"],
  sourcemap: false,
  minify: true,
});

console.log("[JarvisHub Extension] Built into browser-extension/dist");
