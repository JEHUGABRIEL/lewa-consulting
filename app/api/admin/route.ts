import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import type { ActivityEventInput, AdminStore } from "@/lib/admin/constants";
import { clientKey, getActiveSessionFromRequest } from "@/lib/admin/auth";
import { readStore, writeStore } from "@/lib/admin/store";
import { appendActivityEvent, makeActivityEvent } from "@/lib/admin/activity";
import { invalidateStoreCache } from "@/lib/admin/public";
import { validateStorePayload } from "@/lib/admin/validateStore";









export async function GET(req: NextRequest) {
  if (!(await getActiveSessionFromRequest(req))) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  try {
    const store = await readStore();
    return NextResponse.json(store);
  } catch (err) {
    console.error("[admin] readStore failed:", err);
    return NextResponse.json({ error: "Lecture impossible" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await getActiveSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  try {
    const body = (await req.json()) as Partial<AdminStore> & {
      activityEvent?: ActivityEventInput;
      resetActivity?: boolean;
    };

    // Validation sur liste blanche : types, énumérations, format de slug, URL
    // d'images. Seules les collections réellement présentes dans le corps sont
    // retournées — les autres conservent leur valeur courante (fusion partielle),
    // au lieu d'être écrasées par une liste vide.
    const parsed = validateStorePayload(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const { patch, keys } = parsed;

    // Un corps ne portant aucune clé exploitable ne doit pas déclencher
    // d'écriture (ni d'entrée dans le journal d'activité).
    if (keys.length === 0 && !body.activityEvent && !body.resetActivity) {
      return NextResponse.json({ error: "Payload invalide" }, { status: 400 });
    }

    const current = await readStore();
    const candidate: AdminStore = {
      formations: patch.formations ?? current.formations,
      services: patch.services ?? current.services,
      posts: patch.posts ?? current.posts,
      partners: patch.partners ?? current.partners,
      testimonials: patch.testimonials ?? current.testimonials,

      enrollments: patch.enrollments ?? current.enrollments ?? [],

      emailTemplates: patch.emailTemplates ?? current.emailTemplates,

      content: patch.content ?? current.content,





      // Le journal est vidé uniquement via le flag explicite `resetActivity`
      // (bouton « Réinitialiser » du dashboard) : sans lui, le client ne
      // contrôle jamais l'historique — il reste en écriture serveur seule.
      activity: body.resetActivity
        ? []
        : body.activityEvent
          ? appendActivityEvent(
              current.activity ?? [],
              makeActivityEvent({
                ...body.activityEvent,
                username: session.user,
                ip: clientKey(req),
              }),
            )
          : current.activity,
      updatedAt: body.updatedAt,
    };

    // La version précédente est archivée avant écrasement : le store vit dans
    // une ligne unique, une écriture malheureuse serait sinon définitive.
    const store = await writeStore(candidate, { previous: current });





    invalidateStoreCache();
    revalidatePath("/fr", "layout");
    revalidatePath("/en", "layout");
    revalidatePath("/sitemap.xml");

    return NextResponse.json(store);
  } catch (err) {
    console.error("[admin] writeStore failed:", err);
    return NextResponse.json({ error: "Écriture impossible" }, { status: 500 });
  }
}
