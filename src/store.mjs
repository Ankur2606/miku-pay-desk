// Storage: Netlify Blobs in production, a JSON file folder when run locally (npm run dev, tests).
import { mkdir, readFile, writeFile, readdir, rm } from "node:fs/promises";
import path from "node:path";

async function blobStore() {
  if (!(process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT || process.env.AWS_LAMBDA_FUNCTION_NAME)) return null;
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "paydesk", consistency: "strong" });
}
const LOCAL = process.env.PAYDESK_DATA || "/tmp/paydesk-data";
const safe = (k) => k.replace(/[^a-zA-Z0-9_.\-\/]/g, "_");

export async function getJSON(key) {
  const b = await blobStore();
  if (b) return (await b.get(key, { type: "json" })) ?? null;
  try { return JSON.parse(await readFile(path.join(LOCAL, safe(key) + ".json"), "utf8")); } catch { return null; }
}
export async function setJSON(key, value) {
  const b = await blobStore();
  if (b) return void (await b.setJSON(key, value));
  const f = path.join(LOCAL, safe(key) + ".json");
  await mkdir(path.dirname(f), { recursive: true });
  await writeFile(f, JSON.stringify(value));
}
export async function deleteJSON(key) {
  const b = await blobStore();
  if (b) return void (await b.delete(key));
  try { await rm(path.join(LOCAL, safe(key) + ".json"), { force: true }); } catch {}
}
export async function list(prefix) {
  const b = await blobStore();
  if (b) { const r = await b.list({ prefix }); return r.blobs.map((x) => x.key); }
  try { return (await readdir(path.join(LOCAL, safe(prefix)))).map((f) => prefix + f.replace(/\.json$/, "")); } catch { return []; }
}
