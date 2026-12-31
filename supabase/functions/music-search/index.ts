// Metadata search only. Never fetch song streams, downloads, or lyrics here.
const allowedOrigins = ["https://gogoshop.nz", "https://www.gogoshop.nz"];
Deno.serve(async (request) => {
  const origin = request.headers.get("origin") || "";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "public, max-age=120",
    "Vary": "Origin",
  };
  if (allowedOrigins.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  const reply = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers });
  if (request.method !== "GET") return reply({ error: "Method not allowed" }, 405);
  const query = (new URL(request.url).searchParams.get("q") || "").trim();
  if (!query || query.length > 200) return reply({ error: "请输入歌曲名或歌手，最多 200 字。" }, 400);
  try {
    const url = new URL("https://musicjx.com/api/search");
    url.searchParams.set("q", query);
    url.searchParams.set("provider", "netease");
    url.searchParams.set("page", "1");
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error("Source unavailable");
    const data = await response.json();
    if (data.ok === false || !Array.isArray(data.songs)) throw new Error("Invalid search");
    const songs = data.songs.slice(0, 30).map((song: Record<string, unknown>) => {
      let pageUrl = "";
      try {
        const page = new URL(String(song.pageUrl || ""));
        if (page.protocol === "https:" && page.hostname === "musicjx.com") pageUrl = page.href;
      } catch { /* Missing source links use a search page. */ }
      return {
        title: String(song.title || "").slice(0, 200),
        artist: String(song.artist || "").slice(0, 200),
        album: String(song.album || "").slice(0, 200),
        pageUrl: pageUrl || `https://musicjx.com/?q=${encodeURIComponent(query)}`,
      };
    });
    return reply({ songs });
  } catch {
    headers["Cache-Control"] = "no-store";
    return reply({ error: "搜索服务暂时不可用，请稍后重试。" }, 502);
  }
});
