export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith("/albums/")) return env.ASSETS.fetch(request);
    const id = path.slice(8);
    if (request.method !== "GET" || !/^[\w-]{10,150}$/.test(id))
      return new Response("Invalid album", { status: 400 });
    const response = await fetch("https://drive.google.com/embeddedfolderview?id=" + id,
      { redirect: "manual" });
    if (!response.ok) return new Response("Album unavailable", { status: 502 });
    return new Response(response.body, { headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store"
    }});
  }
};
