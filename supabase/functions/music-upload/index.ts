import { createClient } from "npm:@supabase/supabase-js@2";

const bucket = "music-library";
const maximumSize = 50 * 1024 * 1024;
const types: Record<string, string> = {
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac",
  wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac",
  opus: "audio/opus", aif: "audio/aiff", aiff: "audio/aiff", weba: "audio/webm",
};
// The deployed function receives the hash through an environment secret.
// The actual upload credential exists only in the desktop user's DPAPI store.
const configuredHash = Deno.env.get("MUSIC_UPLOAD_KEY_SHA256") || "43c06f1efea9b13402cf991815c2e685d69df14c70e1f29d4ea09be19faaec85";
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

Deno.serve(async (request) => {
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const token = request.headers.get("x-music-upload-key") || "";
  if (token.length < 40 || token.length > 200) return reply({ error: "Unauthorized" }, 401);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const actualHash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
  if (!/^[a-f0-9]{64}$/.test(configuredHash) || actualHash !== configuredHash) {
    return reply({ error: "Unauthorized" }, 401);
  }
  try {
    const body = await request.json();
    const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (body.action === "lyrics") {
      if (typeof body.trackId !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.trackId) ||
          typeof body.lyrics !== "string" || body.lyrics.length > 100000 ||
          !["lrc", "txt"].includes(body.format)) {
        return reply({ error: "Invalid lyrics. Maximum 100000 characters." }, 400);
      }
      const { data, error } = await client.from("music_tracks").update({
        lyrics: body.lyrics.replace(/^\uFEFF/, ""),
        lyrics_format: body.format,
        lyrics_updated_at: new Date().toISOString(),
      }).eq("id", body.trackId).select("id").maybeSingle();
      if (error) throw error;
      if (!data) return reply({ error: "Track not found" }, 404);
      return reply({ updated: true });
    }
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const extension = String(body.extension || "").toLowerCase();
    const hash = String(body.sha256 || "");
    const size = Number(body.size);
    if (!title || title.length > 200 || !types[extension] ||
        !/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(size) ||
        size < 1 || size > maximumSize || !["prepare", "complete"].includes(body.action)) {
      return reply({ error: "Invalid music metadata or file larger than 50 MB" }, 400);
    }
    const { data: existing, error: existingError } = await client.from("music_tracks")
      .select("id").eq("sha256", hash).maybeSingle();
    if (existingError) throw existingError;
    if (existing) return reply({ exists: true });
    const objectPath = `${hash}.${extension}`;
    if (body.action === "prepare") {
      const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(objectPath, { upsert: true });
      if (error) throw error;
      return reply({ signedUrl: data.signedUrl, contentType: types[extension] });
    }
    // Verify a complete uploaded object before exposing it in the public list.
    const { data: objects, error: listError } = await client.storage.from(bucket)
      .list("", { search: objectPath, limit: 10 });
    if (listError) throw listError;
    const uploaded = objects?.find(object => object.name === objectPath);
    if (!uploaded || Number(uploaded.metadata?.size) !== size) {
      return reply({ error: "Uploaded file missing or incomplete. Please retry." }, 409);
    }
    const { error } = await client.from("music_tracks").insert({
      title, extension, size, sha256: hash, object_path: objectPath,
    });
    if (error && error.code !== "23505") throw error;
    return reply({ uploaded: true });
  } catch (error) {
    console.error("Music upload failed", error instanceof Error ? error.message : "request failed");
    return reply({ error: "Music upload failed. Please retry." }, 500);
  }
});
