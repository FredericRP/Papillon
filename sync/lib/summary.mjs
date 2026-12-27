const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const DATE = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Paris" });

const dayKey = (iso) => new Date(iso).toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" });

function formatClass(c) {
  const time = `${TIME.format(new Date(c.start))}-${TIME.format(new Date(c.end))}`;
  const flags = [
    c.canceled && `❌ ${c.status || "annulé"}`,
    !c.canceled && c.status && `ℹ️ ${c.status}`,
    c.test && "📝 contrôle",
    c.kind === "detention" && "⚠️ retenue",
    c.kind === "activity" && "🎭 activité",
  ].filter(Boolean);
  const where = c.rooms?.length ? ` · ${c.rooms.join(", ")}` : "";
  return `    ${time}  ${c.subject}${where}${flags.length ? `  [${flags.join(", ")}]` : ""}`;
}

/** Résumé lisible d'une semaine, pour vérifier à l'œil que les données sont justes. */
export function formatWeek(monday, { classes, assignments }) {
  const lines = [`=== Semaine du ${DAY.format(monday)} ===`];

  if (!classes.length) {
    lines.push("  Aucun cours (vacances, ou emploi du temps pas encore publié).");
  }
  let current;
  for (const c of classes) {
    const key = dayKey(c.start);
    if (key !== current) {
      current = key;
      lines.push(`  ${DAY.format(new Date(c.start))}`);
    }
    lines.push(formatClass(c));
  }

  const canceled = classes.filter(c => c.canceled).length;
  const tests = classes.filter(c => c.test).length;
  lines.push(`  → ${classes.length} cours, dont ${canceled} annulé(s) et ${tests} contrôle(s).`);

  lines.push(`  Devoirs (${assignments.length}) :`);
  for (const a of assignments) {
    const text = a.text.replace(/\s+/g, " ");
    lines.push(`    ${a.done ? "✅" : "📚"} pour ${DATE.format(new Date(a.due))} · ${a.subject} : ${text.length > 90 ? `${text.slice(0, 89)}…` : text}`);
  }
  return lines.join("\n");
}
