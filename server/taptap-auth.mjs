import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const exchangeEndpoint = 'https://cloud-miniapp.tapapis.cn/auth/v1/jscode2session'
const lifetimeMs = 30 * 60 * 1000

// Tokens attest only to a successful exchange for this game. Towns stay on
// the device; the server neither stores player identifiers nor issues cloud saves.
export function createTapAuthServer({appId, appSecret, sessionSecret, fetchImpl = fetch, now = Date.now}) {
  if (!appId || !appSecret || !sessionSecret || Buffer.byteLength(sessionSecret) < 32) {
    throw new Error('请配置 TAPTAP_APP_ID、TAPTAP_APP_SECRET 和至少 32 字节的随机 TAPTAP_SESSION_SECRET')
  }
  const sign = payload => createHmac('sha256', sessionSecret)
    .update('littlecity/tap/session/v1\0').update(appId).update('\0').update(payload).digest('base64url')

  function issue() {
    const expiresAt = now() + lifetimeMs
    const payload = expiresAt + '.' + randomBytes(18).toString('base64url')
    return {token: payload + '.' + sign(payload)}
  }
  function verify(header) {
    const match = /^Bearer (\d{13})\.([A-Za-z0-9_-]{24})\.([A-Za-z0-9_-]{43})$/.exec(header || '')
    if (!match) return null
    const expiresAt = Number(match[1])
    const expected = sign(match[1] + '.' + match[2])
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(match[3])) || expiresAt <= now()) return null
    return {expiresInMs: expiresAt - now()}
  }
  function reply(res, status, value) {
    res.writeHead(status, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'})
    res.end(JSON.stringify(value))
  }
  async function login(req, res) {
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return reply(res, 415, {error:'json_required'})
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 4096) return reply(res, 413, {error:'request_too_large'})
      chunks.push(chunk)
    }
    let body
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
    catch { return reply(res, 400, {error:'invalid_request'}) }
    if (typeof body?.code !== 'string' || !/^\S{1,1024}$/.test(body.code)) return reply(res, 400, {error:'invalid_code'})
    const endpoint = new URL(exchangeEndpoint)
    endpoint.search = new URLSearchParams({appid:appId, secret:appSecret, js_code:body.code, grant_type:'authorization_code'})
    // Only this server receives the credentials. Do not follow redirects or log
    // the upstream URL/body, which contain the app secret and session key.
    const response = await fetchImpl(endpoint, {redirect:'error', signal:AbortSignal.timeout(5000)})
    if (!response.ok) return reply(res, 502, {error:'provider_unavailable'})
    const result = await response.json()
    if (result?.errcode) {
      const invalid = [40029, 1040029].includes(Number(result.errcode))
      return reply(res, invalid ? 401 : 502, {error:invalid ? 'invalid_code' : 'provider_unavailable'})
    }
    if (typeof result?.openid !== 'string' || !result.openid || typeof result?.session_key !== 'string' || !result.session_key) {
      return reply(res, 502, {error:'invalid_provider_response'})
    }
    reply(res, 200, issue())
  }

  return createServer({requestTimeout:10000, headersTimeout:10000}, async (req, res) => {
    try {
      if (req.method === 'POST' && req.url === '/v1/taptap/login') return await login(req, res)
      if (req.method === 'GET' && req.url === '/v1/taptap/session') {
        const valid = verify(req.headers.authorization)
        return reply(res, valid ? 200 : 401, valid || {error:'invalid_session'})
      }
      reply(res, 404, {error:'not_found'})
    } catch {
      if (!res.headersSent && !res.destroyed) reply(res, 502, {error:'provider_unavailable'})
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createTapAuthServer({
    appId:process.env.TAPTAP_APP_ID, appSecret:process.env.TAPTAP_APP_SECRET, sessionSecret:process.env.TAPTAP_SESSION_SECRET,
  })
  server.listen(Number(process.env.PORT || 8787), '127.0.0.1', () => {
    console.log('TapTap 登录服务已监听 127.0.0.1:' + server.address().port)
  })
}
