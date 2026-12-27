#!/usr/bin/env node
// Test de connexion Pronote pour la future synchro avec Google Agenda.
// Usage : voir README.md.
process.env.TZ = "Europe/Paris";

import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

import { describeAccount, enroll, explainError, fetchWeek, login, mondayOf } from "./lib/pronote.mjs";
import { decodeQrImage, parseQrText } from "./lib/qr.mjs";
import { dumpPath, getChild, readState, saveChild, stateDir, writeJson } from "./lib/state.mjs";
import { formatWeek } from "./lib/summary.mjs";

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    child: { type: "string" },
    "qr-text": { type: "string" },
    "qr-image": { type: "string" },
    pin: { type: "string" },
    from: { type: "string" },
    weeks: { type: "string", default: "2" },
    "rotation-test": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

const HELP = `Commandes :
  node spike.mjs enroll --child alice --qr-image capture.png [--pin 1234]
  node spike.mjs enroll --child simon --qr-text '{"jeton":"…","login":"…","url":"…"}'
  node spike.mjs check  --child alice [--from 2027-01-04] [--weeks 2] [--rotation-test]
  node spike.mjs list`;

const ask = async (question) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
};

async function outboundIp() {
  try {
    const res = await fetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout(5000) });
    return (await res.json()).ip;
  } catch {
    return "inconnue";
  }
}

async function printEnvironment() {
  console.log(`Node ${process.version} · ${new Date().toLocaleString("fr-FR")} (Europe/Paris) · IP sortante : ${await outboundIp()}`);
}

function requireChild() {
  const child = args.child?.trim().toLowerCase();
  if (!child || !/^[a-z0-9_-]+$/.test(child)) {
    throw new Error("Indiquez l'enfant avec --child (par exemple --child alice).");
  }
  return child;
}

async function cmdEnroll() {
  const child = requireChild();
  await printEnvironment();

  let text = args["qr-text"];
  if (!text && args["qr-image"]) text = await decodeQrImage(args["qr-image"]);
  if (!text) text = await ask("Collez le contenu du QR code Pronote : ");
  const qr = parseQrText(text);
  console.log(`QR code lu : compte « ${qr.login} » sur ${new URL(qr.url).host}`);

  const pin = args.pin || (await ask("Code PIN à 4 chiffres choisi sur Pronote : "));
  if (!/^\d{4}$/.test(pin)) throw new Error("Le code PIN doit faire 4 chiffres.");

  const { session, auth } = await enroll({
    qr,
    pin,
    askPin: () => ask("Pronote demande le code de double authentification de l'élève : "),
    log: console.log,
  });
  await saveChild(child, auth);

  const who = describeAccount(session);
  console.log(`\n✅ Rattachement réussi : ${who.name} (${who.className}, ${who.school}).`);
  console.log(`Jeton enregistré dans ${stateDir()}. Étape suivante : node spike.mjs check --child ${child}`);
}

async function cmdCheck() {
  const child = requireChild();
  await printEnvironment();

  const stored = await getChild(child);
  let { session, auth } = await login(stored);
  // Le jeton a changé : on l'enregistre avant toute autre requête.
  await saveChild(child, auth);
  const who = describeAccount(session);
  console.log(`✅ Connexion par jeton réussie : ${who.name} (${who.className}, ${who.school}).`);

  if (args["rotation-test"]) {
    ({ session, auth } = await login(auth));
    await saveChild(child, auth);
    console.log("✅ Deuxième connexion avec le nouveau jeton réussie (rotation du jeton OK).");
  }

  const from = args.from ? new Date(`${args.from}T12:00:00`) : new Date();
  if (Number.isNaN(from.getTime())) throw new Error("--from doit être une date AAAA-MM-JJ.");
  const weeks = Math.min(Math.max(Number.parseInt(args.weeks, 10) || 1, 1), 6);

  const dump = { child, account: who, fetchedAt: new Date().toISOString(), weeks: [] };
  for (let i = 0; i < weeks; i++) {
    const monday = mondayOf(from);
    monday.setDate(monday.getDate() + 7 * i);
    const week = await fetchWeek(session, monday);
    dump.weeks.push({ monday: monday.toISOString(), ...week });
    console.log(`\n${formatWeek(monday, week)}`);
  }

  const path = dumpPath(child, new Date().toISOString().slice(0, 10));
  await writeJson(path, dump);
  console.log(`\nDonnées complètes enregistrées dans ${path}`);
}

async function cmdList() {
  const { children } = await readState();
  const names = Object.keys(children);
  if (!names.length) return console.log("Aucun enfant rattaché pour l'instant.");
  for (const name of names) {
    const c = children[name];
    console.log(`${name} : ${c.username} sur ${new URL(c.url).host}, jeton mis à jour le ${new Date(c.updatedAt).toLocaleString("fr-FR")}`);
  }
}

const commands = { enroll: cmdEnroll, check: cmdCheck, list: cmdList };
const command = commands[positionals[0]];

if (args.help || !command) {
  console.log(HELP);
  process.exit(args.help ? 0 : 1);
}

try {
  await command();
} catch (e) {
  console.error(`\n❌ ${e instanceof Error && e.constructor.name !== "Error" ? explainError(e) : e.message ?? e}`);
  if (process.env.DEBUG) console.error(e);
  process.exit(1);
}
