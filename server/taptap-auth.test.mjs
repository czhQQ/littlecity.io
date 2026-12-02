import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createTapAuthServer } from './taptap-auth.mjs'
import { createTapSession } from '../taptap/session.ts'

test('only a successful platform exchange issues a signed, expiring, game-scoped session', async t => {
  let clock = Date.now(), calls = 0
  const fetchImpl = async (url, options) => {
    calls++
    assert.equal(url.origin, 'https://cloud-miniapp.tapapis.cn')
    assert.equal(url.pathname, '/auth/v1/jscode2session')
    assert.equal(url.searchParams.get('appid'), 'test-app')
    assert.equal(url.searchParams.get('secret'), 'test-secret')
    assert.equal(url.searchParams.get('grant_type'), 'authorization_code')
    assert.equal(options.redirect, 'error')
    const code = url.searchParams.get('js_code')
    if (code === 'test-failure') throw Error('simulated provider interruption')
    return Response.json(code === 'test-valid' ? {openid:'test-player', session_key:'test-session-key'} : {errcode:1040029})
  }
  async function start(appId) {
    const server = createTapAuthServer({appId, appSecret:'test-secret', sessionSecret:'test-only-independent-secret-material', fetchImpl, now:() => clock})
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => new Promise(done => server.close(done)))
    return 'http://127.0.0.1:' + server.address().port
  }
  const base = await start('test-app')
  const login = code => fetch(base+'/v1/taptap/login', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({code})})
  const inspect = (token, origin=base) => fetch(origin+'/v1/taptap/session', {headers:{Authorization:'Bearer '+token}})
  assert.equal((await login('')).status, 400)
  assert.equal(calls, 0)
  assert.equal((await login('test-invalid')).status, 401)
  assert.equal((await login('test-failure')).status, 502)
  const response = await login('test-valid')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  const issued = await response.json()
  assert.deepEqual(Object.keys(issued), ['token'])
  assert.doesNotMatch(issued.token, /test-/)
  assert.deepEqual(await (await inspect(issued.token)).json(), {expiresInMs:30*60*1000})
  const changed = String(Number(issued.token.slice(0,13))+1) + issued.token.slice(13)
  assert.equal((await inspect(changed)).status, 401)
  assert.equal((await inspect(issued.token, await start('other-test-app'))).status, 401)
  clock += 30 * 60 * 1000
  assert.equal((await inspect(issued.token)).status, 401)
})

test('client keeps local play independent, verifies before claiming login and can retry', async () => {
  let codes = 0, exchanges = 0, checks = 0
  let codeValid = false, statusCode = 503, platformCurrent = true
  const statuses = []
  const host = {
    login(options) { codes++; queueMicrotask(() => options.success({code:'test-code'})) },
    checkSession(options) { if (platformCurrent) options.success(); else options.fail() },
    request(options) {
      assert.equal(new URL(options.url).origin, 'https://game.example')
      if (options.method === 'POST') {
        exchanges++
        assert.deepEqual(options.data, {code:'test-code'})
        options.success(codeValid ? {statusCode:200, data:{token:'test-token'}} : {statusCode:401})
      } else {
        checks++
        assert.equal(options.header.Authorization, 'Bearer test-token')
        options.success({statusCode, data:{expiresInMs:20}})
      }
    },
  }
  assert.equal(createTapSession(host, '', () => {}), null)
  assert.equal(createTapSession({}, 'https://game.example', () => {}), null)
  const session = createTapSession(host, 'https://game.example', value => statuses.push(value))
  await session.inspect()
  assert.deepEqual(statuses, [])
  await Promise.all([session.login(), session.login()])
  assert.equal(codes, 1)
  assert.equal(exchanges, 1)
  assert.equal(statuses.at(-1), '需重试')
  assert.equal(checks, 0)
  codeValid = true
  await session.login()
  assert.equal(statuses.at(-1), '需重试')
  assert.ok(!statuses.includes('已登录'))
  statusCode = 200
  await session.login()
  assert.equal(statuses.at(-1), '已登录')
  assert.equal(exchanges, 2)
  platformCurrent = false
  await session.inspect()
  assert.equal(session.hasToken, false)
  assert.equal(statuses.at(-1), '已过期')
  platformCurrent = true
  await session.login()
  statusCode = 401
  await session.inspect()
  assert.equal(session.hasToken, false)
  statusCode = 200
  await session.login()
  await new Promise(done => setTimeout(done, 40))
  assert.equal(session.hasToken, false)
  assert.equal(statuses.at(-1), '已过期')
})
