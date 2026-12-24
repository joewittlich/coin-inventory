const fs = require("node:fs");
const path = require("node:path");
require("esbuild").buildSync({
  entryPoints: [path.join(__dirname, "..", "src", "renderer.ts")],
  outfile: path.join(__dirname, "..", "dist", "renderer.js"),
  bundle: true,
  platform: "browser",
  target: "es2022"
});
for (const name of ["index.html", "styles.css"]) {
  fs.copyFileSync(path.join(__dirname, "..", "src", name), path.join(__dirname, "..", "dist", name));
}
