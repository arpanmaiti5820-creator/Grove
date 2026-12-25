import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { MongoClient } from 'mongodb'
import { io } from 'socket.io-client'

// Use a disposable, isolated local database and never load the developer's Atlas URI.
test('Grove integration', { timeout: 60000 }, async (t) => {
  const name = 'grove_test_' + randomUUID().replaceAll('-', '')
  const uri = 'mongodb://127.0.0.1:27017/' + name
  const db = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 })
  await db.connect()
  const dir = await mkdtemp(join(tmpdir(), 'grove-'))
  const origin = 'http://127.0.0.1:31983'
  const server = spawn(process.execPath, ['src/server.js'], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: '31983',
      HOST: '127.0.0.1',
      APP_URL: origin,
      MONGODB_URI: uri,
      UPLOAD_DIR: dir,
      JWT_SECRET: randomUUID(),
      JWT_EXPIRES_IN: '1h',
      SMTP_HOST: '',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      TRUST_PROXY_HOPS: '0',
    },
  })
  let output = '',
    socket
  server.stdout.on('data', (b) => {
    output += b
  })
  server.stderr.pipe(process.stderr)
  t.after(async () => {
    socket?.disconnect()
    if (server.exitCode === null) {
      const end = once(server, 'exit')
      server.kill()
      await end
    }
    await db.db(name).dropDatabase()
    await db.close()
    await rm(dir, { recursive: true, force: true })
  })
  for (let n = 0; n < 100 && !output.includes('Grove at'); n++)
    await new Promise((r) => setTimeout(r, 100))
  assert.match(output, /Grove at/)
  const account = (handle) => ({
    handle,
    name: 'Member ' + handle,
    email: handle + '@example.com',
    password: 'SampleOnly123!',
  })
  const a = account('usera'),
    b = account('userb'),
    c = account('userc')
  async function call(user, url, data, status = 200, method = data ? 'POST' : 'GET') {
    const form = data instanceof FormData
    const r = await fetch(origin + '/api/' + url, {
      method,
      headers: {
        Origin: origin,
        Cookie: user.cookie || '',
        ...(form ? {} : { 'Content-Type': 'application/json' }),
      },
      body: form ? data : JSON.stringify(data),
    })
    const v = await r.json()
    assert.equal(r.status, status, url + ' ' + JSON.stringify(v.error))
    if (r.headers.get('set-cookie')) user.cookie = r.headers.get('set-cookie').split(';')[0]
    return v
  }
  const file = await readFile('public/assets/forest.jpg')
  function photo(audience) {
    const f = new FormData()
    f.set('audience', audience)
    f.set('text', 'One day #outside')
    f.set('media', new Blob([file], { type: 'image/jpeg' }), 'forest.jpg')
    return f
  }
  async function mediaStatus(url, user) {
    const r = await fetch(origin + url, { headers: { Cookie: user.cookie } })
    await r.arrayBuffer()
    return r.status
  }
  await t.test('registration, protected endpoints and private profile fields', async () => {
    await call({}, 'state', undefined, 401)
    for (const u of [a, b, c]) {
      await call(u, 'auth/register', { ...u })
      u.id = (await call(u, 'state')).me
    }
    await call(a, 'profile', { name: 'Test Person', location: 'Town', bio: 'My profile' }, 200, 'PATCH')
    await call(
      a,
      'privacy',
      { profile: 'friends', messages: 'friends', requests: 'everyone', defaultAudience: 'friends' },
      200,
      'PATCH',
    )
    const person = (await call(b, 'state')).people.find((p) => p._id === a.id)
    assert.equal(person.bio, undefined)
    assert.equal(person.email, undefined)
    await call(b, 'messages/' + a.id, { text: 'hello' }, 403)
    const blocked = await fetch(origin + '/api/posts', {
      method: 'POST',
      headers: { Cookie: b.cookie, Origin: 'https://example.com' },
    })
    assert.equal(blocked.status, 403)
  })
  await t.test('friend requests, acceptance and socket delivery', async () => {
    socket = io(origin, {
      extraHeaders: { Cookie: b.cookie, Origin: origin },
      transports: ['websocket'],
      reconnection: false,
    })
    await once(socket, 'connect', { signal: AbortSignal.timeout(5000) })
    const event = once(socket, 'refresh', { signal: AbortSignal.timeout(5000) })
    await call(a, 'links/' + b.id, { action: 'request' })
    assert.equal((await event)[0], 'notifications')
    await call(a, 'links/' + b.id, { action: 'accept' }, 400)
    await call(b, 'links/' + a.id, { action: 'accept' })
    assert.equal((await call(b, 'state')).people.find((p) => p._id === a.id).bio, 'My profile')
  })
  await t.test(
    'friends-only upload, search, comments, saves, likes, update and revocation',
    async () => {
      const { id } = await call(a, 'posts', photo('friends'))
      const p = (await call(b, 'posts?search=%23outside')).posts[0]
      assert.equal(p._id, id)
      assert.equal(await mediaStatus(p.media.url, b), 200)
      assert.equal(await mediaStatus(p.media.url, c), 404)
      assert.equal((await call(c, 'posts?post=' + id)).posts.length, 0)
      assert.deepEqual((await call(c, 'state')).trends, [])
      await call(c, 'posts/' + id + '/like', { on: true }, 404)
      await call(b, 'posts/' + id + '/like', { on: true })
      await call(b, 'posts/' + id + '/save', { on: true })
      await call(b, 'posts/' + id + '/comment', { text: 'Nice' })
      const saved = (await call(b, 'posts?feed=saved')).posts[0]
      assert.deepEqual(saved.likes, [b.id])
      assert.equal(saved.comments[0].text, 'Nice')
      await call(b, 'posts/' + id, undefined, 404, 'DELETE')
      await call(a, 'posts/' + id, { text: 'Just me', audience: 'private' }, 200, 'PATCH')
      assert.equal(await mediaStatus(p.media.url, b), 404)
      assert.equal((await call(b, 'posts?feed=saved')).posts.length, 0)
      await call(a, 'posts/' + id, undefined, 200, 'DELETE')
      assert.equal(await mediaStatus(p.media.url, a), 404)
      const f = photo('public')
      f.set('media', new Blob(['no picture']), 'fake.jpg')
      await call(a, 'posts', f, 400)
    },
  )
  await t.test('story visibility and deletion', async () => {
    await call(a, 'stories', photo('friends'))
    const story = (await call(b, 'state')).stories[0]
    assert.ok(story)
    assert.equal((await call(c, 'state')).stories.length, 0)
    await call(a, 'stories/' + story._id, undefined, 200, 'DELETE')
    assert.equal(await mediaStatus(story.media.url, a), 404)
  })
  await t.test('messages, receipts and removing a friend', async () => {
    const event = once(socket, 'refresh', { signal: AbortSignal.timeout(5000) })
    await call(a, 'messages/' + b.id, { text: 'hi' })
    assert.equal((await event)[0], 'messages')
    assert.equal((await call(b, 'messages/' + a.id))[0].text, 'hi')
    assert.deepEqual(await call(c, 'messages/' + a.id), [])
    await call(b, 'messages/' + a.id + '/read', {})
    assert.equal((await call(a, 'messages/' + b.id))[0].read, true)
    await call(a, 'links/' + b.id, { action: 'remove' })
    await call(a, 'messages/' + b.id, { text: 'hi' }, 403)
  })
  await t.test('single-use password reset, session invalidation and logout', async () => {
    await call(a, 'auth/forgot', { email: a.email })
    for (let n = 0; n < 20 && !output.includes('#reset/'); n++)
      await new Promise((r) => setTimeout(r, 50))
    const token = output.match(/#reset\/([a-f0-9]{64})/)[1],
      password = 'UpdatedPass123!'
    await call({}, 'auth/reset', { token, password })
    await call(a, 'state', undefined, 401)
    await call({}, 'auth/reset', { token, password }, 400)
    await call(a, 'auth/login', { email: a.email, password: a.password }, 401)
    await call(a, 'auth/login', { email: a.email, password })
    const old = { cookie: a.cookie }
    await call(a, 'auth/logout', {})
    await call(old, 'state', undefined, 401)
  })
})
