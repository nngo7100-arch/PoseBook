export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if(path==="/drop-api"){
      if(request.method!=="POST"||request.headers.get("origin")!=="https://posebook-studio.pages.dev")
        return new Response(null,{status:403});
      if(Number(request.headers.get("content-length"))>6000000)return new Response(null,{status:413});
      const endpoint="https://script.google.com/macros/s/AKfycbwI9mjBZlEY72iwJG_E5-dCP_uLZPI8twzq-py_iJFxmwjD95EcNAOrBwtxVAXfbmH1/exec";
      const body=await request.text();
      if(body.length>6000000)return new Response(null,{status:413});
      const upstream=await fetch(endpoint,{method:"POST",body,headers:{"content-type":"text/plain;charset=utf-8"},redirect:"follow"});
      if(!upstream.ok||!upstream.headers.get("content-type")?.includes("application/json"))
        return new Response(null,{status:502});
      return new Response(upstream.body,{headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
    }
    if (!path.startsWith("/albums/")) return env.ASSETS.fetch(request);
    return new Response(null,{status:404});
  }
}
