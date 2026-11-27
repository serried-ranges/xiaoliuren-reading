/** 真实浏览器+本机两个来源：真实HTTP预检和CORS，业务返回为合成fixture，模型请求0。 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { onRequest } from '../../functions/api/_middleware.js';

const html='<!doctype html><meta charset="utf-8"><title>CORS fixture</title><p>本机合成资料</p>';
const pageServer=http.createServer((_req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src http://127.0.0.1:*");res.end(html);});
const deniedServer=http.createServer((_req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src http://127.0.0.1:*");res.end(html);});
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
await listen(pageServer); await listen(deniedServer);
const pageOrigin=`http://127.0.0.1:${pageServer.address().port}`, deniedOrigin=`http://127.0.0.1:${deniedServer.address().port}`;
const traffic=[];let posts=0, cancelled=false, cancelResolve;
const streamCancelled=new Promise(resolve=>{cancelResolve=resolve;});
const api=http.createServer(async(req,res)=>{
  try {
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const url=new URL(req.url,'http://127.0.0.1'), headers=new Headers();
    for(const [name,value]of Object.entries(req.headers))if(value!==undefined)headers.set(name,Array.isArray(value)?value.join(','):value);
    const request=new Request(url,{method:req.method,headers,...(['POST','PUT'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
    traffic.push({method:req.method,origin:headers.get('Origin'),scenario:url.searchParams.get('scenario')||'ok'});
    const response=await onRequest({request,env:{ALLOWED_ORIGINS:pageOrigin+',https://localhost'},next:async()=>{
      assert.equal(headers.get('Authorization'),null);
      if(req.method==='POST'){posts++;assert.equal(headers.get('X-Client-Id'),'synthetic-browser01');await request.json();}
      const scenario=url.searchParams.get('scenario');
      if(scenario==='throw')throw Error('private-internal-sentinel');
      const responseHeaders={'X-Quota-Remaining':'4','X-Quota-Limit':'5','Cache-Control':'no-store'};
      if(scenario==='quota')return Response.json({error:'quota',scope:'user'},{status:429,headers:responseHeaders});
      if(scenario==='stream')return new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('data: {"fake":true}\n\n'));},cancel(){cancelled=true;cancelResolve();}}),{headers:{...responseHeaders,'Content-Type':'text/event-stream'}});
      return Response.json(req.method==='GET'?{available:true,remaining:4,limit:5}:{choices:[{message:{content:'synthetic-only'}}]},{headers:responseHeaders});
    }});
    res.writeHead(response.status,Object.fromEntries(response.headers));
    if(!response.body){res.end();return;}
    const reader=response.body.getReader();
    res.once('close',()=>{if(!res.writableEnded)void reader.cancel().catch(()=>{});});
    try{while(!res.destroyed){const part=await reader.read();if(part.done)break;res.write(part.value);}if(!res.destroyed)res.end();}finally{reader.releaseLock();}
  }catch{if(!res.headersSent)res.writeHead(500);res.end();}
});
await listen(api);
const endpoint=`http://127.0.0.1:${api.address().port}/api/deepseek`;
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const context=await browser.newContext({serviceWorkers:'block'}), page=await context.newPage(), external=[];
 // 页面CSP仅允许本机连接；不启Playwright网络拦截，保留浏览器真实预检与CORS。
 context.on('request',request=>{if(new URL(request.url()).hostname!=='127.0.0.1')external.push(request.url());});
 await page.goto(pageOrigin);
 const fetchCase=async(scenario='',extra={})=>page.evaluate(async({url,extra})=>{
   try{const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Client-Id':'synthetic-browser01',...extra},body:JSON.stringify({messages:[{role:'user',content:'synthetic-only'}]})});return{status:response.status,quota:response.headers.get('X-Quota-Remaining'),body:await response.json()};}catch{return{blocked:true};}
 },{url:endpoint+(scenario?'?scenario='+scenario:''),extra});
 const get=await page.evaluate(async url=>{const response=await fetch(url,{headers:{'X-Client-Id':'synthetic-browser01'}});return{status:response.status,quota:response.headers.get('X-Quota-Remaining'),body:await response.json()};},endpoint);
 assert.equal(get.status,200);assert.equal(get.quota,'4');assert.equal(get.body.available,true);assert.equal(posts,0);
 assert.equal((await fetchCase()).body.choices[0].message.content,'synthetic-only');
 const quota=await fetchCase('quota');assert.equal(quota.status,429);assert.equal(quota.quota,'4');assert.equal(quota.body.scope,'user');
 const thrown=await fetchCase('throw');assert.equal(thrown.status,500);assert.equal(thrown.body.error,'internal_error');assert.doesNotMatch(JSON.stringify(thrown),/private-internal/);
 const before=posts;assert.equal((await fetchCase('',{'X-Unsafe':'not-allowed'})).blocked,true);assert.equal(posts,before,'不允许请求头不得执行POST');
 await page.goto(deniedOrigin);assert.equal((await fetchCase()).blocked,true);assert.equal(posts,before,'伪来源不得执行POST');
 await page.goto(pageOrigin);
 const chunk=await page.evaluate(async url=>{const response=await fetch(url+'?scenario=stream',{method:'POST',headers:{'Content-Type':'application/json','X-Client-Id':'synthetic-browser01'},body:'{"messages":[]}'});const reader=response.body.getReader();const first=await reader.read();await reader.cancel();return new TextDecoder().decode(first.value);},endpoint);
 assert.match(chunk,/fake/);
 let timeout;try{await Promise.race([streamCancelled,new Promise((_resolve,reject)=>{timeout=setTimeout(()=>reject(Error('流取消未传播')),3000);})]);}finally{clearTimeout(timeout);}
 assert.deepEqual(external,[]);assert.equal(cancelled,true);assert.ok(traffic.some(item=>item.method==='OPTIONS'&&item.origin===pageOrigin));
 assert.ok(traffic.some(item=>item.method==='OPTIONS'&&item.origin===deniedOrigin));
 console.log(JSON.stringify({ok:true,browser:'Edge',transport:'real-local-cross-origin-http',preflights:traffic.filter(item=>item.method==='OPTIONS').length,simulatedBusinessPosts:posts,realModelRequests:0,checks:['GET额度头可读','POST成功','429错误可读','异常500可读且脱敏','非法头阻断','伪来源阻断','SSE取消传播']},null,2));
 await context.close();
}finally{
 await browser.close();
 for(const server of[api,pageServer,deniedServer]){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
