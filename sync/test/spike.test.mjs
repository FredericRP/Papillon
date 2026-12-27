process.env.TZ = "Europe/Paris";

import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { SuspendedIPError } from "@blockshub/pawnote-lts";
import QRCode from "qrcode";

import { explainError, htmlToText, mondayOf, normalizeAssignment, normalizeClass } from "../lib/pronote.mjs";
import { decodeQrImage, parseQrText } from "../lib/qr.mjs";
import { formatWeek } from "../lib/summary.mjs";

const QR = { jeton: "ABC", login: "eleve1", url: "https://0000000a.index-education.net/pronote/mobile.eleve.html" };

test("lit le JSON d'un QR code Pronote", () => {
  assert.deepEqual(parseQrText(` ${JSON.stringify({ ...QR, extra: 1 })}\n`), QR);
  assert.throws(() => parseQrText("pas du json"), /JSON attendu/);
  assert.throws(() => parseQrText('{"login":"x"}'), /jeton, login et url/);
});

test("décode une capture PNG du QR code", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qr-"));
  const file = join(dir, "qr.png");
  await QRCode.toFile(file, JSON.stringify(QR));
  assert.deepEqual(parseQrText(await decodeQrImage(file)), QR);
  await writeFile(join(dir, "x.txt"), "bonjour");
  await assert.rejects(decodeQrImage(join(dir, "x.txt")), /Image non reconnue/);
});

test("enregistre l'état de façon atomique et privée", async () => {
  process.env.SYNC_STATE_DIR = await mkdtemp(join(tmpdir(), "state-"));
  const { getChild, saveChild } = await import("../lib/state.mjs");
  await assert.rejects(getChild("alice"), /enroll --child alice/);
  await saveChild("alice", { token: "t1", url: QR.url });
  await saveChild("alice", { token: "t2" });
  const saved = await getChild("alice");
  assert.equal(saved.token, "t2");
  assert.equal(saved.url, QR.url);
  const file = join(process.env.SYNC_STATE_DIR, "pronote.json");
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.ok(JSON.parse(await readFile(file, "utf8")).children.alice);
});

const lesson = (over = {}) => ({
  is: "lesson",
  id: "42#1",
  startDate: new Date("2027-01-04T08:00:00+01:00"),
  endDate: new Date("2027-01-04T09:00:00+01:00"),
  subject: { name: "MATHÉMATIQUES" },
  classrooms: ["B12"],
  teacherNames: ["M. DUPONT"],
  groupNames: [],
  canceled: false,
  test: false,
  ...over,
});

test("normalise cours, annulations et contrôles comme Papillon", () => {
  assert.equal(normalizeClass(lesson()).canceled, false);
  assert.equal(normalizeClass(lesson({ status: "Prof. absent" })).canceled, true);
  assert.equal(normalizeClass(lesson({ canceled: true })).canceled, true);
  assert.equal(normalizeClass(lesson({ test: true })).test, true);
  assert.equal(normalizeClass({ ...lesson(), is: "detention", title: undefined }).subject, "Retenue");
});

test("convertit la description HTML des devoirs en texte", () => {
  assert.equal(htmlToText("<p>Exercices&nbsp;12 &amp; 13</p><div>p. 45<br/>DS lundi</div>"), "Exercices 12 & 13\np. 45\nDS lundi");
  const a = normalizeAssignment({ id: "1", subject: { name: "FRANÇAIS" }, deadline: new Date("2027-01-05T00:00:00+01:00"), done: false, description: "<p>Lire</p>", attachments: [] });
  assert.equal(a.text, "Lire");
});

test("trouve le lundi de la semaine en heure de Paris", () => {
  assert.equal(mondayOf(new Date("2027-01-08T23:30:00+01:00")).toISOString(), "2027-01-03T23:00:00.000Z");
  assert.equal(mondayOf(new Date("2027-01-10T12:00:00+01:00")).getDate(), 4);
});

test("résume une semaine lisiblement", () => {
  const text = formatWeek(new Date(2027, 0, 4), {
    classes: [normalizeClass(lesson()), normalizeClass(lesson({ id: "2", status: "Cours annulé", startDate: new Date("2027-01-04T10:00:00+01:00"), endDate: new Date("2027-01-04T11:00:00+01:00") }))],
    assignments: [normalizeAssignment({ id: "1", subject: { name: "ANGLAIS" }, deadline: new Date("2027-01-05T00:00:00+01:00"), done: true, description: "Vocabulaire", attachments: [] })],
  });
  assert.match(text, /08:00-09:00 {2}MATHÉMATIQUES · B12/);
  assert.match(text, /❌ Cours annulé/);
  assert.match(text, /2 cours, dont 1 annulé\(s\)/);
  assert.match(text, /✅ pour .* ANGLAIS : Vocabulaire/);
  assert.match(formatWeek(new Date(2027, 0, 4), { classes: [], assignments: [] }), /Aucun cours/);
});

test("explique les erreurs Pronote en français", () => {
  assert.match(explainError(new SuspendedIPError()), /suspendu l'adresse IP/);
  assert.match(explainError(new Error("boum")), /Erreur inattendue : boum/);
});
