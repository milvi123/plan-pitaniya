import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const types = {
  "style.css": "text/css; charset=utf-8",
  "client.js": "text/javascript; charset=utf-8",
  "hero.jpg": "image/jpeg",
};
const assets = {};
for (const [file, type] of Object.entries(types)) {
  assets["/" + file] = { type, data: (await readFile(file)).toString("base64") };
}
const files = ["auth.js", "planner.js", "pages.js", "worker.js"];
const source = await Promise.all(files.map(file => readFile(file, "utf8")));
const manifest = await readFile(".openai/hosting.json", "utf8").catch(error => {
  if (error.code !== "ENOENT") throw error;
  return readFile("hosting.json", "utf8");
});
const migrations = "dist/.openai/drizzle";
await mkdir(migrations + "/meta", { recursive: true });
await mkdir("dist/server", { recursive: true });
await writeFile("dist/.openai/hosting.json", manifest);
await copyFile("schema.sql", migrations + "/0000_planner.sql");
await copyFile("migration-journal.json", migrations + "/meta/_journal.json");
await writeFile("dist/server/index.js", "const assets = " + JSON.stringify(assets) + ";\n" + source.join("\n"));
