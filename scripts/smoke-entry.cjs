const { app } = require("electron");
const path = require("node:path");
app.setPath("userData", process.argv[2]);
require(path.join(__dirname, "..", "dist", "desktop", "main.js"));
