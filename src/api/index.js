/**
 * FadeMail · API 入口
 *
 * 各资源模块加载时向 router 注册路由；本文件只负责 CORS / 错误兜底 / 响应加工。
 */
import { match } from './router.js';
import { fail, withCors, corsHeaders, ensureAttachmentSchema } from '../lib.js';

import './frontend.js';
import './messages.js';
import './auth.js';
import './v1.js';
import './admin.js';

export async function handleApi(request, env, ctx, url) {
  await ensureAttachmentSchema(env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request, env) });
  }

  // JSON 请求体上限，避免用超大 JSON 消耗 Worker 内存/CPU
  if (request.method !== 'GET' && /application\/json/i.test(request.headers.get('content-type') || '')) {
    const len = parseInt(request.headers.get('content-length') || '0', 10);
    if (Number.isFinite(len) && len > 1024 * 1024) {
      return withCors(fail('请求体过大', 413), request, env);
    }
  }

  const hit = match(request.method, url.pathname);
  if (!hit) return withCors(fail('接口不存在', 404), request, env);

  let res;
  try {
    res = await hit.handler({ request, env, ctx, params: hit.params, url });
  } catch (e) {
    const rid = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    console.error('[api]', rid, url.pathname, e && e.stack ? e.stack : e);
    res = fail('服务器内部错误，请稍后重试（' + rid + '）', 500);
  }

  const out = new Headers(res.headers);
  out.set('x-content-type-options', 'nosniff');
  if (!out.has('referrer-policy')) out.set('referrer-policy', 'no-referrer');
  return withCors(new Response(res.body, { status: res.status, headers: out }), request, env);
}
