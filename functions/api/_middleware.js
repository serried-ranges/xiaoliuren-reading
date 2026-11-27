/** 仅免费代理路径的CORS；额度/鉴权/上游流继续由deepseek处理。 */
import { originAllowed } from './deepseek.js';

const METHODS = ['GET', 'POST'];
const REQUEST_HEADERS = new Set(['content-type', 'x-client-id']);

function reject(status, error, headers = {}) {
  return new Response(JSON.stringify({ error }), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers,
  } });
}

function withCors(response, origin) {
  if (!origin) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Expose-Headers', 'X-Quota-Remaining, X-Quota-Limit');
  headers.delete('Access-Control-Allow-Credentials');
  const vary = (headers.get('Vary') || '').split(',').map(value => value.trim()).filter(Boolean);
  if (!vary.some(value => value.toLowerCase() === 'origin') && !vary.includes('*')) vary.push('Origin');
  headers.set('Vary', vary.join(', '));
  // 不读取/缓冲body；保留SSE分块及客户端取消传播。
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function onRequest(context) {
  const { request, env, next } = context;
  if (new URL(request.url).pathname !== '/api/deepseek') return next();
  const origin = request.headers.get('Origin') || '';
  if (!originAllowed(request, env)) return reject(403, 'forbidden');
  if (request.method === 'OPTIONS') {
    const method = (request.headers.get('Access-Control-Request-Method') || '').toUpperCase();
    const requested = (request.headers.get('Access-Control-Request-Headers') || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
    if (!origin || !METHODS.includes(method) || requested.some(value => !REQUEST_HEADERS.has(value))) return withCors(reject(403, 'forbidden'), origin);
    return withCors(new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Client-Id',
      'Access-Control-Max-Age': '600', 'Cache-Control': 'no-store',
    } }), origin);
  }
  if (!METHODS.includes(request.method)) return withCors(reject(405, 'method_not_allowed', { Allow: 'GET, POST, OPTIONS' }), origin);
  try {
    return withCors(await next(), origin);
  } catch {
    // 下游尚未返回Response时的未知异常；不输出堆栈/请求/Key，不假称额度已退。
    // 已开始SSE后的错误仍由原代理流负责，不能在此重放请求或重包正文。
    return withCors(reject(500, 'internal_error'), origin);
  }
}
