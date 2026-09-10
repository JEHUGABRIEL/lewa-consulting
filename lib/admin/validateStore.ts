// ---------------------------------------------------------------------------
// Validation du corps de POST /api/admin.
//
// Avant : le corps était recopié tel quel dans le store, et toute collection
// absente retombait sur `[]`. Une requête ne contenant que `{ "content": … }`
// vidait donc formations, services, actualités, partenaires et témoignages en
// une fois — sans validation d'un seul champ, et sans possibilité de revenir
// en arrière (constat F-04 de l'audit).
//
// Ici, chaque collection est validée sur liste blanche : types, énumérations,
// format de slug, URL d'images limitées au CDN du cabinet et aux chemins
// locaux, plafonds de taille. Les champs inconnus sont retirés plutôt que
// stockés. Une collection absente du corps n'est pas validée et n'apparaît pas
// dans le résultat : l'appelant conserve alors la valeur courante (fusion
// partielle explicite), au lieu de l'écraser par une liste vide.
//
// Pas de dépendance externe : les formes à valider sont peu nombreuses et
// stables, et le projet n'embarque aucune bibliothèque de schéma.
// ---------------------------------------------------------------------------

import {
  formationCategories,
  formationLevels,
  postCategories,
  serviceIcons,
  type AdminStore,
  type EmailTemplates,
  type EnrollmentRequest,
  type FormationItem,
  type PartnerItem,
  type PostItem,
  type ServiceItem,
  type TestimonialItem,
} from "./constants";

// ---- Plafonds -------------------------------------------------------------

const MAX_ITEMS = 500;
const MAX_ENROLLMENTS = 10_000;
const MAX_SHORT = 200;
const MAX_LONG = 2_000;
const MAX_CONTENT_KEYS = 5_000;
const MAX_CONTENT_VALUE = 20_000;
const MAX_TEMPLATE_BODY = 10_000;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const CATEGORY_VALUES = formationCategories.map((c) => c.value);
const LEVEL_VALUES = formationLevels.map((l) => l.value);
const ICON_VALUES = serviceIcons.map((i) => i.value);
const POST_CATEGORY_VALUES = postCategories.map((c) => c.value);

// ---- Erreur de validation --------------------------------------------------

class Invalid extends Error {}

function fail(path: string, detail: string): never {
  throw new Invalid(`${path} : ${detail}`);
}

// ---- Primitives ------------------------------------------------------------

function str(v: unknown, path: string, max = MAX_SHORT): string {
  if (typeof v !== "string") fail(path, "chaîne attendue");
  if (v.length > max) fail(path, `trop long (${v.length} caractères, maximum ${max})`);
  return v;
}

function optStr(v: unknown, path: string, max = MAX_SHORT): string | undefined {
  return v === undefined || v === null ? undefined : str(v, path, max);
}

function slug(v: unknown, path: string): string {
  const s = str(v, path, 120);
  if (!SLUG_RE.test(s)) {
    fail(path, "slug invalide (minuscules, chiffres et tirets uniquement)");
  }
  return s;
}

function oneOf(v: unknown, values: string[], path: string): string {
  const s = str(v, path, 60);
  if (!values.includes(s)) fail(path, `valeur inattendue « ${s} »`);
  return s;
}

function optOneOf(v: unknown, values: string[], path: string): string | undefined {
  return v === undefined || v === null || v === "" ? undefined : oneOf(v, values, path);
}

// Une image est soit vide, soit un chemin local (/…), soit une URL du CDN du
// cabinet. On refuse tout autre hôte : le store alimente les balises <img> du
// site public, et une URL tierce y ferait fuiter la navigation des visiteurs.
function image(v: unknown, path: string): string {
  const s = str(v, path, 500);
  if (s === "") return s;
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  if (s.startsWith("https://res.cloudinary.com/")) return s;
  fail(path, "image refusée (chemin local ou https://res.cloudinary.com/ attendu)");
}

function isoDate(v: unknown, path: string): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const s = str(v, path, 60);
  if (Number.isNaN(Date.parse(s))) fail(path, "date invalide");
  return s;
}

function arr(v: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(v)) fail(path, "tableau attendu");
  if (v.length > max) fail(path, `trop d'entrées (${v.length}, maximum ${max})`);
  return v;
}

function obj(v: unknown, path: string): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail(path, "objet attendu");
  return v as Record<string, unknown>;
}

// `undefined` est retiré pour que JSON.stringify n'écrive pas de clés vides.
function compact<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) {
    if (o[k] === undefined) delete o[k];
  }
  return o;
}

// ---- Collections -----------------------------------------------------------

function formations(v: unknown): FormationItem[] {
  return arr(v, "formations", MAX_ITEMS).map((raw, i) => {
    const o = obj(raw, `formations[${i}]`);
    return compact<FormationItem>({
      slug: slug(o.slug, `formations[${i}].slug`),
      category: oneOf(o.category, CATEGORY_VALUES, `formations[${i}].category`),
      image: image(o.image, `formations[${i}].image`),
      price: str(o.price ?? "", `formations[${i}].price`, 60),
      level: optOneOf(o.level, LEVEL_VALUES, `formations[${i}].level`),
      name: optStr(o.name, `formations[${i}].name`),
      updatedAt: isoDate(o.updatedAt, `formations[${i}].updatedAt`),
      deletedAt: isoDate(o.deletedAt, `formations[${i}].deletedAt`),
    });
  });
}

function services(v: unknown): ServiceItem[] {
  return arr(v, "services", MAX_ITEMS).map((raw, i) => {
    const o = obj(raw, `services[${i}]`);
    return compact<ServiceItem>({
      slug: slug(o.slug, `services[${i}].slug`),
      icon: oneOf(o.icon, ICON_VALUES, `services[${i}].icon`),
      image: image(o.image, `services[${i}].image`),
      name: optStr(o.name, `services[${i}].name`),
      deletedAt: isoDate(o.deletedAt, `services[${i}].deletedAt`),
    });
  });
}

function posts(v: unknown): PostItem[] {
  return arr(v, "posts", MAX_ITEMS).map((raw, i) => {
    const o = obj(raw, `posts[${i}]`);
    return compact<PostItem>({
      slug: slug(o.slug, `posts[${i}].slug`),
      category: oneOf(o.category, POST_CATEGORY_VALUES, `posts[${i}].category`),
      image: image(o.image, `posts[${i}].image`),
      name: optStr(o.name, `posts[${i}].name`),
      updatedAt: isoDate(o.updatedAt, `posts[${i}].updatedAt`),
      deletedAt: isoDate(o.deletedAt, `posts[${i}].deletedAt`),
    });
  });
}

function partners(v: unknown): PartnerItem[] {
  return arr(v, "partners", MAX_ITEMS).map((raw, i) => {
    const o = obj(raw, `partners[${i}]`);
    return compact<PartnerItem>({
      name: str(o.name ?? "", `partners[${i}].name`),
      tagline: str(o.tagline ?? "", `partners[${i}].tagline`, MAX_LONG),
      image: image(o.image, `partners[${i}].image`),
      imageAlt: str(o.imageAlt ?? "", `partners[${i}].imageAlt`),
      deletedAt: isoDate(o.deletedAt, `partners[${i}].deletedAt`),
    });
  });
}

function testimonials(v: unknown): TestimonialItem[] {
  return arr(v, "testimonials", MAX_ITEMS).map((raw, i) => {
    const o = obj(raw, `testimonials[${i}]`);
    return compact<TestimonialItem>({
      name: str(o.name ?? "", `testimonials[${i}].name`),
      image: image(o.image, `testimonials[${i}].image`),
      imageAlt: str(o.imageAlt ?? "", `testimonials[${i}].imageAlt`),
      deletedAt: isoDate(o.deletedAt, `testimonials[${i}].deletedAt`),
    });
  });
}

function enrollments(v: unknown): EnrollmentRequest[] {
  return arr(v, "enrollments", MAX_ENROLLMENTS).map((raw, i) => {
    const o = obj(raw, `enrollments[${i}]`);
    const status = oneOf(o.status, ["pending", "confirmed"], `enrollments[${i}].status`);
    return compact<EnrollmentRequest>({
      id: str(o.id, `enrollments[${i}].id`, 60),
      formation: str(o.formation ?? "", `enrollments[${i}].formation`),
      name: str(o.name ?? "", `enrollments[${i}].name`),
      phone: str(o.phone ?? "", `enrollments[${i}].phone`, 40),
      countryCode: optStr(o.countryCode, `enrollments[${i}].countryCode`, 8),
      email: optStr(o.email, `enrollments[${i}].email`),
      availability: optStr(o.availability, `enrollments[${i}].availability`),
      status: status as EnrollmentRequest["status"],
      createdAt: str(o.createdAt, `enrollments[${i}].createdAt`, 60),
      confirmedAt: isoDate(o.confirmedAt, `enrollments[${i}].confirmedAt`),
      startDate: isoDate(o.startDate, `enrollments[${i}].startDate`),
      reminderSentAt: isoDate(o.reminderSentAt, `enrollments[${i}].reminderSentAt`),
      deletedAt: isoDate(o.deletedAt, `enrollments[${i}].deletedAt`),
    });
  });
}

function emailTemplates(v: unknown): EmailTemplates {
  const o = obj(v, "emailTemplates");
  const one = (key: "confirmation" | "reminder") => {
    const t = obj(o[key], `emailTemplates.${key}`);
    return {
      subject: str(t.subject ?? "", `emailTemplates.${key}.subject`, 300),
      body: str(t.body ?? "", `emailTemplates.${key}.body`, MAX_TEMPLATE_BODY),
    };
  };
  return { confirmation: one("confirmation"), reminder: one("reminder") };
}

// Segments interdits : empêchent qu'une clé de contenu atteigne la chaîne de
// prototypes lors de la fusion dans les messages i18n (src/i18n/request.ts).
const FORBIDDEN_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);

function contentMap(v: unknown, path: string): Record<string, string> {
  const o = obj(v, path);
  const keys = Object.keys(o);
  if (keys.length > MAX_CONTENT_KEYS) {
    fail(path, `trop de clés (${keys.length}, maximum ${MAX_CONTENT_KEYS})`);
  }
  const out: Record<string, string> = {};
  for (const key of keys) {
    if (key.split(".").some((s) => FORBIDDEN_SEGMENTS.has(s))) {
      fail(`${path}.${key}`, "segment de clé interdit");
    }
    out[key] = str(o[key], `${path}.${key}`, MAX_CONTENT_VALUE);
  }
  return out;
}

function content(v: unknown): { fr: Record<string, string>; en: Record<string, string> } {
  const o = obj(v, "content");
  return {
    fr: contentMap(o.fr ?? {}, "content.fr"),
    en: contentMap(o.en ?? {}, "content.en"),
  };
}

// ---- API publique ----------------------------------------------------------

// Sous-ensemble validé du corps : seules les clés réellement présentes y
// figurent. L'appelant complète avec le store courant.
export type StorePatch = Partial<
  Pick<
    AdminStore,
    | "formations"
    | "services"
    | "posts"
    | "partners"
    | "testimonials"
    | "enrollments"
    | "emailTemplates"
    | "content"
  >
>;

export type ValidationResult =
  | { ok: true; patch: StorePatch; keys: string[] }
  | { ok: false; error: string };

const VALIDATORS = {
  formations,
  services,
  posts,
  partners,
  testimonials,
  enrollments,
  emailTemplates,
  content,
} as const;

export function validateStorePayload(body: unknown): ValidationResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Corps de requête invalide : objet attendu." };
  }
  const source = body as Record<string, unknown>;
  const patch: StorePatch = {};
  const keys: string[] = [];

  try {
    for (const [key, validate] of Object.entries(VALIDATORS)) {
      if (!(key in source)) continue; // absente → l'appelant garde la valeur courante
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (patch as any)[key] = (validate as (v: unknown) => unknown)(source[key]);
      keys.push(key);
    }
  } catch (err) {
    if (err instanceof Invalid) {
      return { ok: false, error: `Contenu refusé — ${err.message}` };
    }
    throw err;
  }

  return { ok: true, patch, keys };
}
