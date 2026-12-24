const fs = require("node:fs");
const path = require("node:path");

const out = path.join(__dirname, "..", "dist-webdemo");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
require("esbuild").buildSync({
  entryPoints: [path.join(__dirname, "..", "src", "webdemo", "entry.ts")],
  outfile: path.join(out, "renderer.js"),
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "es2022"
});
for (const name of ["index.html", "styles.css"]) {
  fs.copyFileSync(path.join(__dirname, "..", "src", "shared", "ui", name), path.join(out, name));
}
console.log("webdemo built in dist-webdemo/");
