import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import worker from "./dist/server/index.js";

const port = Number(process.env.MEAL_PORT || 4183);
const origin = "http://127.0.0.1:" + port;
const storage = process.env.MEAL_DB || "meal.sqlite";
const db = new DatabaseSync(storage);
db.exec("PRAGMA foreign_keys = ON");
if (!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'accounts'").get()) {
  db.exec(await readFile("schema.sql", "utf8"));
}

const keyFile = storage + ".key";
const MEAL_AUTH_SECRET = process.env.MEAL_AUTH_SECRET || await readFile(keyFile, "utf8").catch(async error => {
  if (error.code !== "ENOENT") throw error;
  const key = randomBytes(32).toString("hex");
  await writeFile(keyFile, key, { flag: "wx" });
  return key;
});

const DB = {
  prepare(query) {
    const statement = db.prepare(query);
    return { bind(...args) { return {
      first: () => statement.get(...args) ?? null,
      run: () => ({ meta: statement.run(...args) }),
      all: () => ({ results: statement.all(...args) }),
      execute: () => statement.columns().length
        ? { results: statement.all(...args) }
        : { meta: statement.run(...args) },
    }; } };
  },
  async batch(statements) {
    db.exec("BEGIN");
    try {
      const results = statements.map(statement => statement.execute());
      db.exec("COMMIT");
      return results;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },
};

createServer(async (req, res) => {
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 24000) return res.writeHead(413).end();
      chunks.push(chunk);
    }
    const response = await worker.fetch(new Request(origin + req.url, {
      method: req.method,
      headers: req.headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    }), { DB, MEAL_AUTH_SECRET });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () => console.log(origin));
