interface Reply {
  statusCode: number;
  data?: {token?: string; expiresInMs?: number};
}
interface Host {
  login?(options: {timeout: number; success(r: {code?: string}): void; fail(): void}): void;
  request?(options: {
    url: string; method: 'GET'|'POST'; data?: {code: string}; header: Record<string, string>; timeout: number;
    success(r: Reply): void; fail(): void;
  }): void;
  checkSession?(options: {success(): void; fail(): void}): void;
}
export type LoginStatus = '未登录' | '验证中' | '已登录' | '需重试' | '已过期';

// This single-player game never sends town codes or the clipboard to the
// service. Its optional platform session lives only for this game process.
export function createTapSession(host: Host, origin: string, changed: (status: LoginStatus) => void) {
  if (!origin || !host.login || !host.request) return null;
  let token = '';
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let pending: Promise<void> | undefined;

  function request(method: 'GET'|'POST', route: string, data?: {code: string}) {
    return new Promise<Reply>((resolve, reject) => host.request!({
      method, url:origin+route, timeout:8000, data,
      header:method === 'GET' ? {Authorization:'Bearer '+token} : {'Content-Type':'application/json'},
      success:resolve, fail:() => reject(new Error('无法连接登录服务')),
    }));
  }
  function expire() {
    clearTimeout(expiry);
    token = '';
    changed('已过期');
  }
  async function authenticate() {
    const code = await new Promise<string>((resolve, reject) => host.login!({
      timeout:8000, success:r => r.code ? resolve(r.code) : reject(new Error('未获取登录凭证')),
      fail:() => reject(new Error('未获取登录凭证')),
    }));
    const result = await request('POST', '/v1/taptap/login', {code});
    if (result.statusCode !== 200 || typeof result.data?.token !== 'string' || !result.data.token) throw new Error('凭证验证失败');
    token = result.data.token;
  }
  async function check(interactive: boolean) {
    changed('验证中');
    if (token && host.checkSession) {
      const current = await new Promise<boolean>(resolve => host.checkSession!({
        success:() => resolve(true), fail:() => resolve(false),
      }));
      if (!current) expire();
    }
    if (!token) {
      if (!interactive) return;
      await authenticate();
    }
    const result = await request('GET', '/v1/taptap/session');
    if (result.statusCode === 401) { expire(); return }
    const ttl = result.data?.expiresInMs;
    if (!token || result.statusCode !== 200 || typeof ttl !== 'number' || !Number.isFinite(ttl) || ttl <= 0) throw new Error('会话验证失败');
    clearTimeout(expiry);
    expiry = setTimeout(expire, Math.min(ttl, 30 * 60 * 1000));
    changed('已登录');
  }
  function run(interactive: boolean) {
    if (pending) return pending;
    if (!interactive && !token) return Promise.resolve();
    pending = check(interactive).catch(() => changed('需重试')).finally(() => { pending = undefined });
    return pending;
  }
  return {
    inspect: () => run(false),
    login: () => run(true),
    get hasToken() { return Boolean(token) },
  };
}
