/**
 * FadeMail · 邮箱登录/找回（/api/auth/*）
 *
 * 只支持「地址 + 密码」证明所有权。不再提供“仅凭密码列出所有邮箱”的接口，
 * 避免把密码变成全局索引和可探测的预言机。
 */
import { add } from './router.js';
import { pubMailbox } from './common.js';
import {
  json, fail, nowSec, rateLimit, clientIp, cleanText, hashPassword, safeEqual,
} from '../lib.js';

const DUMMY_SALT = '00000000000000000000000000000000';

async function verifyMailboxPassword(env, address, password) {
  const mb = await env.DB.prepare('SELECT * FROM mailboxes WHERE address = ?').bind(address).first();
  // 无论邮箱是否存在都做一次 PBKDF2，降低按响应时间枚举地址的空间
  const salt = mb && mb.pw_salt ? mb.pw_salt : DUMMY_SALT;
  const hash = await hashPassword(password, salt);
  const ok = !!mb && !!mb.pw_hash && safeEqual(hash, mb.pw_hash);
  return { mb, ok };
}

add('POST', '/api/auth/login', async ({ request, env }) => {
  const ip = clientIp(request);
  const rl = await rateLimit(env, `login:${ip}`, 10, 600);
  if (!rl.allowed) return fail('尝试过于频繁，请 10 分钟后再试', 429);

  const body = await request.json().catch(() => ({}));
  const address = cleanText(body.address, 120).toLowerCase();
  const password = (body.password || '').toString();
  if (!address || !password) return fail('请输入邮箱地址和密码', 400);

  const { mb, ok } = await verifyMailboxPassword(env, address, password);
  if (!ok) return fail('邮箱或密码不正确', 401);
  if (mb.expires_at <= nowSec()) return fail('邮箱已过期', 410);
  // 登录成功等于证明所有权，把访问密钥一并交还，换设备后也能直接读信
  return json({ ok: true, mailbox: pubMailbox(mb, { withKey: true }) });
});

add('POST', '/api/auth/recover', async ({ request, env }) => {
  const ip = clientIp(request);
  const rl = await rateLimit(env, `recover:${ip}`, 8, 600);
  if (!rl.allowed) return fail('尝试过于频繁，请 10 分钟后再试', 429);

  const body = await request.json().catch(() => ({}));
  const address = cleanText(body.address, 120).toLowerCase();
  const password = (body.password || '').toString();
  if (!address || !password) return fail('请输入邮箱地址和密码', 400);

  const addrLimit = await rateLimit(env, `recover:a:${address}`, 10, 600);
  if (!addrLimit.allowed) return fail('尝试过于频繁，请稍后再试', 429);

  const { mb, ok } = await verifyMailboxPassword(env, address, password);
  if (!ok) return fail('邮箱或密码不正确', 401);
  if (mb.expires_at <= nowSec()) return fail('邮箱已过期', 410);
  return json({ ok: true, mailbox: pubMailbox(mb, { withKey: true }) });
});
