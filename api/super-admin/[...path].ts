/**
 * Vercel Serverless Function للوحة السوبر أدمن
 * يدعم جميع المسارات: /api/super-admin/* على الدومين الرئيسي أو الساب دومين (admin.domain.com)
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { handleSuperAdminAction, SuperAdminEnvConfig } from '../../scripts/super-admin-core';

function readEnvFromProcess(): SuperAdminEnvConfig {
  return {
    supabaseUrl: (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim(),
    supabaseAnonKey: (
      process.env.SUPABASE_ANON_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim(),
    serviceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    adminEmail: (process.env.SUPER_ADMIN_EMAIL || '').trim(),
    adminUsername: (process.env.SUPER_ADMIN_USERNAME || '').trim(),
    adminPassword: (process.env.SUPER_ADMIN_PASSWORD || '').trim(),
    adminPin: (process.env.SUPER_ADMIN_PIN || '').trim(),
  };
}

function readJsonBody(req: IncomingMessage & { body?: any }): Promise<any> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      try {
        return Promise.resolve(req.body ? JSON.parse(req.body) : {});
      } catch {
        return Promise.resolve({});
      }
    }
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

export default async function handler(
  req: IncomingMessage & { query?: Record<string, string | string[]>; body?: any },
  res: ServerResponse
): Promise<void> {
  // السماح بالوصول الآمن من الدومين والساب دومين (admin.*)
  const origin = String(req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Super-Admin-Token, Authorization');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // استخراج اسم الـ action سواء من req.query.path أو من URL مباشرة
  let action = '';
  const pathParam = req.query?.path;
  if (Array.isArray(pathParam) && pathParam.length > 0) {
    action = pathParam.join('/');
  } else if (typeof pathParam === 'string' && pathParam) {
    action = pathParam;
  } else {
    const parsed = new URL(req.url || '/', 'http://localhost');
    action = parsed.pathname.replace(/^\/api\/super-admin\/?/, '');
  }

  const method = req.method || 'GET';
  const token = String(req.headers['x-super-admin-token'] || '');
  const payload = method === 'POST' || method === 'PATCH' ? await readJsonBody(req) : {};

  const result = await handleSuperAdminAction({
    action,
    method,
    token,
    payload,
    env: readEnvFromProcess(),
  });

  res.writeHead(result.status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(result.body));
}
