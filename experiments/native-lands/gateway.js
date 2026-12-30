// The only public surface of a native release. Never proxy a URL, headers, cookies
// or a response policy supplied by a visitor or a land.
const route = /^\/api\/native-lands\/(valhodl|dsb)\/(current\.json|[a-f0-9]{64}\/(?:health|entry|scene\.(js|css)))$/;
const fail = status => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

export async function nativeAsset(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") return fail(405);
  const match = route.exec(new URL(request.url).pathname);
  if (!match) return fail(404);
  const [, land, file, type] = match;
  const service = land === "valhodl" ? env.VALHODL_ASSETS : env.DSB_ASSETS;
  if (!service) return fail(404);
  const controller = new AbortController();
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(Error("Land unavailable")); }, 5000);
    });
    const response = await Promise.race([service.fetch(new Request("https://native.internal/" + file, {
      method: request.method, redirect: "manual", signal: controller.signal
    })), timeout]);
    if (response.status !== 200) return fail([204,404,410,429].includes(response.status) ? response.status : 503);
    if (file.endsWith("/health") || file.endsWith("/entry")) return fail(503);
    const mime = type === "js" ? "text/javascript" : type === "css" ? "text/css" : "application/json";
    return new Response(request.method === "HEAD" ? null : response.body, { headers: {
      "Content-Type": mime + "; charset=utf-8", "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": type ? "public, max-age=31536000, immutable" : "no-store"
    } });
  } catch {
    return fail(503);
  } finally {
    clearTimeout(timer);
  }
}
