import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export const stateDir = () =>
  resolve(process.env.SYNC_STATE_DIR || new URL("../state", import.meta.url).pathname);

const stateFile = () => join(stateDir(), "pronote.json");

export async function readState() {
  try {
    return JSON.parse(await readFile(stateFile(), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return { children: {} };
    throw e;
  }
}

// Écriture atomique : fichier temporaire puis renommage, pour ne jamais
// perdre le jeton Pronote (il change à chaque connexion).
export async function writeJson(path, data) {
  await mkdir(stateDir(), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, path);
}

export async function saveChild(child, auth) {
  const state = await readState();
  state.children[child] = { ...state.children[child], ...auth, updatedAt: new Date().toISOString() };
  await writeJson(stateFile(), state);
}

export async function getChild(child) {
  const entry = (await readState()).children[child];
  if (!entry) {
    throw new Error(`Aucun compte enregistré pour « ${child} ». Lancez d'abord : node spike.mjs enroll --child ${child}`);
  }
  return entry;
}

export const dumpPath = (child, date) => join(stateDir(), `${child}-${date}.json`);
