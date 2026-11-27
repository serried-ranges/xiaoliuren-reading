import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/_middleware.js';
import { originAllowed } from '../functions/api/deepseek.js';

let called = 0;
const request = (method='OPTIONS', origin='https://localhost', extra={}, url='https://x6ren.cn/api/deepseek') => new Request(url, {method, headers:{...(origin ? {Origin:origin}:{}), ...extra}});
const preflight = {'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,x-client-id'};
const run = (req, options={}) => onRequest({request:req,env:options.env||{},next:async()=>{called++;return options.response||new Response('ok');}});
for (const origin of ['https://localhost','https://x6ren.cn','https://www.x6ren.cn']) {
  const res=await run(request('OPTIONS',origin,preflight));
  assert.equal(res.status,204); assert.equal(res.headers.get('Access-Control-Allow-Origin'),origin);
  assert.equal(res.headers.get('Access-Control-Allow-Credentials'),null);
  assert.match(res.headers.get('Access-Control-Allow-Methods'),/POST/);
  assert.match(res.headers.get('Access-Control-Allow-Headers'),/X-Client-Id/);
}
assert.equal(called,0,'预检不能读D1或调用上游');
for (const origin of ['null','https://localhost.evil.example','http://localhost','https://evil.example']) {
  const res=await run(request('OPTIONS',origin,preflight));assert.equal(res.status,403);assert.equal(res.headers.get('Access-Control-Allow-Origin'),null);
}
assert.equal((await run(request('OPTIONS','',preflight))).status,403);
for (const headers of [{...preflight,'Access-Control-Request-Method':'DELETE'},{...preflight,'Access-Control-Request-Headers':'authorization'},{...preflight,'Access-Control-Request-Headers':'x-extra'}]) assert.equal((await run(request('OPTIONS','https://localhost',headers))).status,403);
assert.equal((await run(request('OPTIONS','https://localhost',preflight),{env:{ALLOWED_ORIGINS:'https://x6ren.cn'}})).status,403,'自定义配置不被隐式扩大');
assert.equal((await run(request('OPTIONS','https://localhost',preflight),{env:{ALLOWED_ORIGINS:'https://x6ren.cn,https://localhost'}})).status,204);
for (const status of [200,400,429,500,503]) {
  const response=new Response('fake-body',{status,headers:{'X-Quota-Remaining':'3','X-Quota-Limit':'5',Vary:'Accept-Encoding','Cache-Control':'no-store'}});
  const res=await run(request('POST'),{response});
  assert.equal(res.status,status);assert.equal(await res.text(),'fake-body');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'),'https://localhost');
  assert.match(res.headers.get('Access-Control-Expose-Headers'),/X-Quota-Remaining/);
  assert.equal(res.headers.get('Vary'),'Accept-Encoding, Origin');assert.equal(res.headers.get('X-Quota-Remaining'),'3');
}
const before=called;
assert.equal((await run(request('POST','https://evil.example'))).status,403);assert.equal(called,before);
assert.equal((await run(request('DELETE'))).status,405);assert.equal(called,before);
const other=await run(request('GET','https://evil.example',{},'https://x6ren.cn/api/other'));
assert.equal(other.status,200);assert.equal(other.headers.get('Access-Control-Allow-Origin'),null);
assert.equal((await run(request('GET',''))).headers.get('Access-Control-Allow-Origin'),null);
assert.equal(originAllowed(request('POST'),{}),true);
let pulled=0,cancelled=false;
const body=new ReadableStream({pull(controller){pulled++;controller.enqueue(new TextEncoder().encode('data: fake\n\n'));},cancel(){cancelled=true;}},{highWaterMark:0});
const stream=await run(request('POST'),{response:new Response(body,{headers:{'Content-Type':'text/event-stream'}})});
assert.equal(pulled,0,'middleware不提前缓冲SSE');
assert.equal(stream.headers.get('Content-Type'),'text/event-stream');
await stream.body.cancel();assert.equal(cancelled,true);
console.log('PASS App免费代理CORS：精确来源/预检拒绝/自定义名单/错误响应/额度头/SSE取消；上游真实调用0');

const methodDenied=await run(request('DELETE'));
assert.equal(methodDenied.headers.get('Allow'),'GET, POST, OPTIONS');
for (const method of ['GET','POST']) {
  const failure=await onRequest({request:request(method),env:{},next:async()=>{throw Error('private-internal-sentinel');}});
  assert.equal(failure.status,500);assert.equal(failure.headers.get('Access-Control-Allow-Origin'),'https://localhost');
  assert.equal(failure.headers.get('Cache-Control'),'no-store');assert.equal(failure.headers.get('Content-Type'),'application/json; charset=utf-8');
  const text=await failure.text();assert.equal(JSON.parse(text).error,'internal_error');assert.doesNotMatch(text,/private-internal|stack|sk-/);
}
console.log('PASS 异常500保留CORS且不泄露内部信息，405含Allow；无新增模型调用');
