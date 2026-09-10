import { NextRequest, NextResponse } from "next/server";
import { v2 as cloudinary } from "cloudinary";
import { getActiveSessionFromRequest } from "@/lib/admin/auth";

export const bodySizeLimit = "10mb";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const ALLOWED_TYPES = /^image\/(png|jpe?g|webp|avif|gif)$/i;
const MAX_BYTES = 8 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Reconnaissance du format par les octets d'en-tête.
//
// `file.type` est déclaré par le navigateur et librement falsifiable : s'y fier
// seul laissait déposer n'importe quel fichier (HTML, SVG, exécutable) sur le
// CDN du cabinet, sous une URL publique et durable. On vérifie donc la
// signature réelle, et on transmet à Cloudinary le type reconnu plutôt que
// `auto`, qui accepte de classer en « raw » ce qui n'est pas une image.
// ---------------------------------------------------------------------------

function sniffImageType(buf: Buffer): string | null {
  const ascii = (start: number, end: number) => buf.subarray(start, end).toString("latin1");

  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (buf.length >= 6 && (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a")) {
    return "image/gif";
  }
  if (buf.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    return "image/webp";
  }
  // AVIF : boîte ISOBMFF `ftyp` suivie d'une marque de compatibilité connue.
  if (buf.length >= 12 && ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand === "avif" || brand === "avis" || brand === "mif1" || brand === "msf1") {
      return "image/avif";
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  const session = await getActiveSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  if (
    !process.env.CLOUDINARY_CLOUD_NAME ||
    !process.env.CLOUDINARY_API_KEY ||
    !process.env.CLOUDINARY_API_SECRET
  ) {
    return NextResponse.json(
      { error: "Stockage d'images non configuré sur le serveur." },
      { status: 503 },
    );
  }

  try {
    const form = await req.formData();
    const file = form.get("file");

    if (!(file instanceof File) || !file.size) {
      return NextResponse.json({ error: "Fichier manquant." }, { status: 400 });
    }
    if (!ALLOWED_TYPES.test(file.type)) {
      return NextResponse.json(
        { error: "Format non accepté (PNG, JPG, WEBP, AVIF, GIF)." },
        { status: 400 },
      );
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "Image trop volumineuse (8 Mo maximum)." },
        { status: 400 },
      );
    }

    const publicId = `admin/uploads/${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    const buffer = Buffer.from(await file.arrayBuffer());

    // Contrôle décisif : la signature réelle du fichier. Le type annoncé par le
    // navigateur (vérifié plus haut) ne sert plus qu'à rejeter tôt.
    const sniffed = sniffImageType(buffer);
    if (!sniffed) {
      return NextResponse.json(
        { error: "Ce fichier n'est pas une image (PNG, JPG, WEBP, AVIF, GIF)." },
        { status: 400 },
      );
    }

    const result = await new Promise<{ secure_url?: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { public_id: publicId, resource_type: "image", overwrite: false },
        (error, resultData) => {
          if (error) reject(error);
          else resolve(resultData ?? {});
        },
      );
      stream.end(buffer);
    });

    if (!result.secure_url) {
      throw new Error("Cloudinary n'a pas retourné d'URL.");
    }

    return NextResponse.json({ url: result.secure_url });
  } catch (err) {
    console.error("[admin] upload failed:", err);
    return NextResponse.json({ error: "Échec de l'import de l'image." }, { status: 500 });
  }
}
