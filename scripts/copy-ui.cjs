const fs = require("node:fs");
const path = require("node:path");
require("esbuild").buildSync({
  entryPoints: [path.join(__dirname, "..", "src", "desktop", "ui-entry.ts")],
  outfile: path.join(__dirname, "..", "dist", "desktop", "renderer.js"),
  bundle: true,
  platform: "browser",
  target: "es2022"
});
for (const name of ["index.html", "styles.css"]) {
  fs.copyFileSync(path.join(__dirname, "..", "src", "shared", "ui", name), path.join(__dirname, "..", "dist", "desktop", name));
}
