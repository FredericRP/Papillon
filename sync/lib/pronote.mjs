import { randomUUID } from "node:crypto";

import {
  AccessDeniedError,
  AccountDisabledError,
  AccountKind,
  assignmentsFromWeek,
  AuthenticateError,
  BadCredentialsError,
  BusyPageError,
  createSessionHandle,
  DoubleAuthMode,
  finishLoginManually,
  loginQrCode,
  loginToken,
  PageUnavailableError,
  parseTimetable,
  RateLimitedError,
  SecurityError,
  securitySave,
  securitySource,
  SuspendedIPError,
  timetableFromWeek,
  translateToWeekNumber,
  UnreachableError,
} from "@blockshub/pawnote-lts";

// Nom de l'appareil tel qu'il apparaîtra dans Pronote (30 caractères max).
export const DEVICE_NAME = "Synchro agenda famille";

// Même user-agent que Papillon (utils/pronote/fetcher.ts) : Pronote le vérifie.
const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 PRONOTE Mobile APP Version/2.0.11";

export const fetcher = async (options) => {
  const response = await fetch(options.url, {
    method: options.method,
    headers: { ...options.headers, "User-Agent": USER_AGENT },
    body: options.method !== "GET" ? options.content : undefined,
    redirect: options.redirect,
  });
  const content = await response.text();
  return {
    content,
    status: response.status,
    get headers() {
      return response.headers;
    },
  };
};

const toAuth = (refresh, deviceUUID) => ({
  url: refresh.url,
  username: refresh.username,
  token: refresh.token,
  kind: refresh.kind,
  navigatorIdentifier: refresh.navigatorIdentifier,
  deviceUUID,
});

/**
 * Premier rattachement par QR code. `askPin` est appelé seulement si Pronote
 * exige le code de double authentification de l'élève.
 */
export async function enroll({ qr, pin, askPin, log = () => {} }) {
  const deviceUUID = randomUUID();
  const session = createSessionHandle(fetcher);
  let refresh;

  try {
    refresh = await loginQrCode(session, { qr, pin, deviceUUID });
  } catch (error) {
    if (!(error instanceof SecurityError)) throw error;
    const handle = error.handle;

    if (handle.shouldCustomPassword || handle.shouldCustomDoubleAuth) {
      throw new Error(
        "Pronote demande de choisir un nouveau mot de passe ou de configurer la double authentification. " +
          "Connectez-vous une fois sur Pronote web avec le compte de l'enfant pour terminer cette étape, puis recommencez."
      );
    }

    log("Pronote demande de déclarer ce nouvel appareil.");
    await securitySource(session, DEVICE_NAME);
    if (handle.shouldEnterSource && !handle.shouldEnterPIN) {
      await securitySave(session, handle, { mode: DoubleAuthMode.MGDA_NotificationSeulement, deviceName: DEVICE_NAME });
    } else {
      const securityPin = await askPin();
      await securitySave(session, handle, { pin: securityPin, deviceName: DEVICE_NAME });
    }

    const { authentication, identity, initialUsername } = handle.context;
    refresh = await finishLoginManually(session, authentication, identity, initialUsername);
  }

  return { session, auth: toAuth(refresh, deviceUUID) };
}

/** Connexion par jeton. Le jeton renvoyé remplace l'ancien : à enregistrer aussitôt. */
export async function login(stored) {
  const session = createSessionHandle(fetcher);
  const refresh = await loginToken(session, {
    url: stored.url,
    username: stored.username,
    token: stored.token,
    kind: stored.kind ?? AccountKind.STUDENT,
    deviceUUID: stored.deviceUUID,
    navigatorIdentifier: stored.navigatorIdentifier,
  });
  return { session, auth: toAuth(refresh, stored.deviceUUID) };
}

export function describeAccount(session) {
  const resource = session.user.resources[0];
  return {
    name: session.user.name,
    school: resource?.establishmentName,
    className: resource?.className,
  };
}

// Statuts traités comme annulation, repris de services/pronote/timetable.ts.
const CANCELED_STATUSES = new Set([
  "Cours annulé",
  "Prof. absent",
  "Classe absente",
  "Prof./pers. absent",
  "Sortie pédagogique",
]);

export function normalizeClass(c) {
  const base = {
    id: c.id,
    start: c.startDate.toISOString(),
    end: c.endDate.toISOString(),
    notes: c.notes || undefined,
  };
  if (c.is === "lesson") {
    return {
      ...base,
      kind: "lesson",
      subject: c.subject?.name ?? "Cours",
      rooms: c.classrooms ?? [],
      teachers: c.teacherNames ?? [],
      groups: c.groupNames ?? [],
      status: c.status,
      canceled: Boolean(c.canceled) || CANCELED_STATUSES.has(c.status),
      test: Boolean(c.test),
    };
  }
  if (c.is === "detention") {
    return { ...base, kind: "detention", subject: c.title ?? "Retenue", rooms: c.classrooms ?? [] };
  }
  return { ...base, kind: "activity", subject: c.title ?? "Activité" };
}

export const htmlToText = (html = "") =>
  html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export function normalizeAssignment(a) {
  return {
    id: a.id,
    subject: a.subject?.name ?? "",
    due: a.deadline.toISOString(),
    done: Boolean(a.done),
    text: htmlToText(a.description),
    attachments: (a.attachments ?? []).map(f => ({ name: f.name, url: f.url })),
  };
}

/** Lundi (00:00, heure locale) de la semaine qui contient `date`. */
export function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

export async function fetchWeek(session, monday) {
  const weekNumber = translateToWeekNumber(monday, session.instance.firstMonday);
  const timetable = await timetableFromWeek(session, weekNumber);
  parseTimetable(session, timetable, {
    withSuperposedCanceledClasses: false,
    withCanceledClasses: true,
    withPlannedClasses: true,
  });
  const assignments = await assignmentsFromWeek(session, weekNumber);
  return {
    weekNumber,
    classes: timetable.classes.map(normalizeClass).sort((a, b) => a.start.localeCompare(b.start)),
    assignments: assignments.map(normalizeAssignment).sort((a, b) => a.due.localeCompare(b.due)),
  };
}

/** Message en français, et conduite à tenir, pour chaque erreur Pronote connue. */
export function explainError(e) {
  if (e instanceof SuspendedIPError)
    return "Pronote a suspendu l'adresse IP de ce serveur. Ne relancez pas tout de suite (attendez au moins 30 minutes) : si cela se reproduit, il faudra héberger la synchro ailleurs.";
  if (e instanceof RateLimitedError)
    return "Pronote limite le nombre de requêtes : attendez quelques minutes avant de relancer.";
  if (e instanceof BadCredentialsError)
    return "Pronote refuse l'identification : le code PIN est faux, ou le QR code a expiré. Générez-en un nouveau.";
  if (e instanceof AccessDeniedError || e instanceof AccountDisabledError)
    return "Pronote refuse l'accès à ce compte (compte désactivé ou accès mobile interdit par l'établissement).";
  if (e instanceof AuthenticateError)
    return `Échec d'authentification : ${e.message}. Si le jeton n'est plus valable, refaites le rattachement par QR code.`;
  if (e instanceof UnreachableError || e instanceof PageUnavailableError || e instanceof BusyPageError)
    return "Le serveur Pronote ne répond pas ou est indisponible : réessayez plus tard.";
  if (e instanceof TypeError && e.message === "fetch failed")
    return `Impossible de joindre le serveur Pronote (${e.cause?.code ?? e.cause?.message ?? "réseau"}) : vérifiez l'adresse, ou un blocage réseau du serveur.`;
  return `Erreur inattendue : ${e?.message ?? e}`;
}
