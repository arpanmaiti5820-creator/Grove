import { db, env, production, demo } from './config.js'
import nodemailer from 'nodemailer'
import { randomBytes, createHash } from 'node:crypto'
import { Readable } from 'node:stream'
const digest = (x) => createHash('sha256').update(x).digest('hex')
const cloud = env.CLOUDINARY_URL ? (await import('cloudinary')).default.v2 : null
const resource = (name) => (/\.(mp4|webm)$/.test(name) ? 'video' : 'image')
const publicId = (name) => 'grove/' + name.split('.')[0]
async function blocked(me, member) {
  const [user, others] = await Promise.all([
    member || users.findOne({ _id: me }, { projection: { blocked: 1 } }),
    users.distinct('_id', { blocked: me }),
  ])
  return [...new Set([...(user?.blocked || []), ...others])]
}
import multer from 'multer'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileTypeFromBuffer } from 'file-type'
import {
  posts,
  stories,
  messages,
  notices,
  users,
  links,
  check,
  field,
  pair,
  id,
  uploads,
  maxMB,
} from './config.js'

const upload = multer({
  limits: { fileSize: maxMB * 1024 * 1024, files: 1, fields: 12, fieldSize: 16000 },
}).single('media')
const audiences = ['public', 'friends', 'private']
function choice(v, options) {
  check(options.includes(v), 'Choose a valid option.')
  return v
}
// Signed multipart uploads bypass the SDK's streaming transport while preserving
// authenticated delivery and the existing Grove media access checks.
async function uploadToCloud(file, filename, mime) {
  const cfg = cloud.config()
  const { cloud_name, api_key, api_secret } = cfg
  check(cloud_name && api_key && api_secret, 'Cloud media storage is not configured.', 503)
  const prefix = new URL(cfg.upload_prefix || 'https://api.cloudinary.com')
  check(prefix.protocol === 'https:' && !prefix.username && !prefix.password &&
    (prefix.hostname === 'api.cloudinary.com' || /^api-[a-z0-9-]+\.cloudinary\.com$/.test(prefix.hostname)),
    'Invalid cloud media storage endpoint.', 503)
  const endpoint = new URL('/v1_1/' + encodeURIComponent(cloud_name) + '/' + resource(filename) + '/upload', prefix)
  const assetId = publicId(filename)
  for (let attempt = 1; attempt <= 2; attempt++) {
    const params = {
      public_id: assetId,
      timestamp: Math.floor(Date.now() / 1000),
      type: 'authenticated',
      overwrite: 'false',
    }
    const signature = cloud.utils.api_sign_request(params, api_secret)
    const form = new FormData()
    for (const [key, value] of Object.entries(params)) form.append(key, String(value))
    form.append('api_key', api_key)
    form.append('signature', signature)
    form.append('file', new Blob([file.buffer], { type: mime }), filename)
    let response, result, networkError
    try {
      response = await fetch(endpoint, {
        method: 'POST', body: form, redirect: 'error', signal: AbortSignal.timeout(40000),
      })
      result = await response.json().catch(() => null)
    } catch (error) {
      networkError = error
    }
    if (response?.ok && result?.public_id === assetId &&
      (!result.type || result.type === 'authenticated') &&
      (!result.resource_type || result.resource_type === resource(filename))) {
      return
    }
    const status = response?.status
    let detail = String(result?.error?.message ||
      networkError?.name || 'Unexpected or invalid upload response')
    // Never print keys, secrets, signed request data or the full provider response.
    for (const sensitive of [api_secret, api_key, signature, env.CLOUDINARY_URL]) {
      if (sensitive) detail = detail.split(String(sensitive)).join('[redacted]')
    }
    detail = detail.replace(/cloudinary:\/\/[^\s]+/gi, '[redacted]').replace(/[\r\n]/g, ' ').slice(0, 350)
    console.error('[Cloudinary upload]', { attempt, status: status || 'network', message: detail })
    const retryable = !!networkError || status >= 500 || (response?.ok && !result)
    if (attempt === 1 && retryable) {
      await new Promise((resolve) => setTimeout(resolve, 750))
      continue
    }
    if (status === 401 || status === 403)
      check(false, 'Media storage authentication failed. Contact the administrator.', 502)
    check(false, 'Media upload failed. Please try again later.', 502)
  }
}

async function media(file, photoOnly = false) {
  if (!file) return null
  const type = await fileTypeFromBuffer(file.buffer)
  const photo = ['jpg', 'png', 'webp', 'gif'].includes(type?.ext)
  check(
    photo || (!photoOnly && ['mp4', 'webm'].includes(type?.ext)),
    photoOnly
      ? 'Choose a JPG, PNG, GIF or WebP image.'
      : 'Choose a JPG, PNG, GIF, WebP, MP4 or WebM file.',
  )
  const filename = (cloud ? 'c-' : '') + id() + '.' + type.ext
  if (cloud) await uploadToCloud(file, filename, type.mime)
  else {
    check(!production, 'Cloud media storage is not configured.', 503)
    await fs.writeFile(path.join(uploads, filename), file.buffer, { flag: 'wx' })
  }
  return { url: '/media/' + filename, kind: photo ? 'image' : 'video' }
}
async function discard(url) {
  if (url?.startsWith('/media/c-')) {
    const name = path.basename(url)
    if (cloud)
      await cloud.uploader.destroy(publicId(name), {
        resource_type: resource(name),
        type: 'authenticated',
      })
    return
  }
  if (url?.startsWith('/media/')) await fs.rm(path.join(uploads, path.basename(url)), { force: true })
}
export async function cleanup() {
  const old = stories.find({ expires: { $lte: new Date() } })
  for await (const s of old) {
    await discard(s.media.url)
    await stories.deleteOne({ _id: s._id })
  }
}
async function friends(me) {
  const rows = await links.find({ members: me, status: 'friends' }).toArray()
  return rows.map((l) => l.members.find((m) => m !== me))
}
// Reuse the audience filter for feeds, individual posts, uploads and interactions.
async function access(user) {
  const [deny, contacts] = await Promise.all([blocked(user._id, user), friends(user._id)])
  return { deny, contacts, filter: await visible(user._id, deny, contacts) }
}
async function visible(me, deny, contacts) {
  if (!deny) [deny, contacts] = await Promise.all([blocked(me), friends(me)])
  return {
    hidden: { $ne: true },
    $and: [{ author: { $nin: deny } }],
    $or: [{ author: me }, { audience: 'public' }, { author: { $in: contacts }, audience: 'friends' }],
  }
}
async function postFor(me, postId, member) {
  const filter = member ? (await access(member)).filter : await visible(me)
  const p = await posts.findOne({ _id: postId, ...filter })
  check(p, 'Post unavailable.', 404)
  return p
}
const ok = (res) => res.json({ ok: true })
export function social(app, io) {
  // The initiating tab applies its own write. Other tabs still receive live updates.
  function broadcast(req, target, topic) {
    const sender = io.sockets.sockets.get(req.get('X-Grove-Socket'))
    const channel = sender?.data.user === req.me._id ? target.except(sender.id) : target
    channel.emit('refresh', topic)
  }

  app.use(['/api', '/media'], (req, res, next) => {
    check(!req.me.suspended, 'Account suspended', 403)
    next()
  })
  async function chatData(req) {
    const text = field(req.body.text, 2000, req.file ? 0 : 1),
      reply = field(req.body.reply, 180)
    const attachment = await media(req.file)
    if (attachment?.kind === 'video' && req.body.voice === 'yes') attachment.kind = 'audio'
    return {
      text: text || (attachment?.kind === 'audio' ? 'Voice message' : 'Attachment'),
      attachment,
      reply,
    }
  }
  const admin = (u) => !demo && !!env.ADMIN_USER_ID && u._id === env.ADMIN_USER_ID
  const reports = db.collection('reports'),
    rooms = db.collection('groups')
  const allowed = async (a, b) =>
    a !== b &&
    !!(await users.findOne({ _id: b, blocked: { $ne: a } })) &&
    !!(await users.findOne({ _id: a, blocked: { $ne: b } }))
  async function group(me, g) {
    const room = await rooms.findOne({ _id: g, members: me })
    check(room, 'Group unavailable', 404)
    return room
  }
  io.on('connection', (s) => {
    const from = s.data.user
    let time = 0,
      n = 0
    s.on('signal', async (msg) => {
      try {
        if (Date.now() - time > 10000) {
          time = Date.now()
          n = 0
        }
        if (
          ++n > 100 ||
          !msg ||
          typeof msg.to !== 'string' ||
          JSON.stringify(msg).length > 32000 ||
          !['typing', 'offer', 'answer', 'ice', 'end'].includes(msg.type)
        )
          return
        if (
          (await users.findOne({ _id: from }))?.suspended ||
          !(await allowed(from, msg.to)) ||
          !(await links.findOne({ _id: pair(from, msg.to), status: 'friends' }))
        )
          return
        io.to(msg.to).emit('signal', { from, type: msg.type, data: msg.data })
      } catch {}
    })
  })
  app.post('/api/verify', async (req, res) => {
    const me = req.me._id
    if (req.body.code) {
      const r = await users.updateOne(
        { _id: me, verifyHash: digest(field(req.body.code, 32, 8)), verifyUntil: { $gt: new Date() } },
        { $set: { verified: true }, $unset: { verifyHash: '', verifyUntil: '' } },
      )
      check(r.modifiedCount, 'Invalid or expired code.')
      return ok(res)
    }
    check(
      !req.me.verifySent || Date.now() - req.me.verifySent > 60000,
      'Wait a minute before resending.',
    )
    const code = randomBytes(6).toString('hex')
    await users.updateOne(
      { _id: me },
      {
        $set: {
          verifyHash: digest(code),
          verifyUntil: new Date(Date.now() + 600000),
          verifySent: new Date(),
        },
      },
    )
    if (env.SMTP_HOST)
      await nodemailer
        .createTransport({
          host: env.SMTP_HOST,
          port: +env.SMTP_PORT || 587,
          secure: env.SMTP_SECURE === 'true',
          ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
        })
        .sendMail({
          from: env.MAIL_FROM,
          to: req.me.email,
          subject: 'Verify your Grove email',
          text: 'Your verification code is ' + code + ' and expires in 10 minutes.',
        })
    else if (!production) console.log('Development verification code:', code)
    res.json({ local: !env.SMTP_HOST })
  })
  app.post('/api/member/:target', async (req, res) => {
    const me = req.me._id,
      t = req.params.target,
      a = req.body.action
    check(me !== t && (await users.findOne({ _id: t })), 'Member unavailable')
    if (a === 'block' || a === 'unblock') {
      await users.updateOne({ _id: me }, { [a === 'block' ? '$addToSet' : '$pull']: { blocked: t } })
      if (a === 'block') {
        await links.deleteOne({ _id: pair(me, t) })
        for (const [x, y] of [
          [me, t],
          [t, me],
        ])
          await users.updateOne({ _id: x }, { $pull: { following: y } })
        io.to(t).emit('signal', { from: me, type: 'end' })
      }
    } else {
      check(await allowed(me, t), 'Unavailable', 403)
      choice(a, ['follow', 'unfollow'])
      await users.updateOne({ _id: me }, { [a === 'follow' ? '$addToSet' : '$pull']: { following: t } })
      if (a === 'follow') await notify(t, me, 'follow')
    }
    io.emit('refresh', 'people')
    ok(res)
  })
  app.post('/api/report', async (req, res) => {
    const target = field(req.body.target, 64, 1),
      kind = choice(req.body.kind, ['member', 'post'])
    const item =
      kind === 'post' ? await postFor(req.me._id, target) : await users.findOne({ _id: target })
    check(item, 'Unavailable')
    await reports.insertOne({
      _id: id(),
      target,
      kind,
      from: req.me._id,
      reason: field(req.body.reason, 500, 3),
      summary: kind === 'post' ? item.text : item.name,
      created: new Date(),
    })
    ok(res)
  })
  app.post('/api/moderate/:rid', async (req, res) => {
    check(admin(req.me), 'Admin only', 403)
    const r = await reports.findOne({ _id: req.params.rid })
    check(r, 'Report closed')
    if (req.body.action === 'hide' && r.kind === 'post')
      await posts.updateOne({ _id: r.target }, { $set: { hidden: true } })
    else if (req.body.action === 'suspend' && r.kind === 'member') {
      check(r.target !== req.me._id, 'Cannot suspend yourself')
      await users.updateOne({ _id: r.target }, { $set: { suspended: true } })
      await db.collection('sessions').deleteMany({ user: r.target })
      io.in(r.target).disconnectSockets(true)
    } else choice(req.body.action, ['dismiss'])
    await reports.deleteOne({ _id: r._id })
    broadcast(req, io, 'posts')
    ok(res)
  })
  app.post('/api/groups', async (req, res) => {
    const me = req.me._id,
      ids = req.body.members
    check(Array.isArray(ids) && ids.length >= 2 && ids.length <= 24, 'Select 2–24 friends.')
    const members = [...new Set([me, ...ids])]
    check(
      members.length >= 3 &&
        ids.every((x) => typeof x === 'string') &&
        (await friends(me)).filter((x) => ids.includes(x)).length === ids.length,
      'Choose friends only.',
    )
    for (const a of members)
      for (const b of members)
        if (a < b) check(await allowed(a, b), 'These members cannot share a group.')
    const room = { _id: 'g-' + id(), members, name: field(req.body.name, 60, 1) }
    await rooms.insertOne(room)
    io.to(members).emit('refresh', 'messages')
    res.json(room)
  })
  app.post('/api/groups/:g', upload, async (req, res) => {
    const me = req.me._id,
      room = await group(me, req.params.g)
    if (req.body.leave) await rooms.updateOne({ _id: room._id }, { $pull: { members: me } })
    else
      await messages.insertOne({
        _id: id(),
        thread: room._id,
        from: me,
        group: true,
        ...(await chatData(req)),
        created: new Date(),
      })
    io.to(room.members).emit('refresh', 'messages')
    ok(res)
  })
  app.post('/api/story/:sid', async (req, res) => {
    const me = req.me._id,
      s = await stories.findOne({
        _id: req.params.sid,
        expires: { $gt: new Date() },
        ...(await visible(me)),
      })
    check(s, 'Story unavailable')
    if (req.body.pin !== undefined) {
      check(me === s.author, 'Author only', 403)
      await stories.updateOne(
        { _id: s._id },
        {
          $set: {
            pin: !!req.body.pin,
            expires: req.body.pin ? new Date('9999-01-01') : new Date(+s.created + 86400000),
          },
        },
      )
      broadcast(req, io, 'stories')
    } else if (me !== s.author) {
      const reaction = choice(req.body.reaction || '', ['', '❤️', '😂', '👏', '🔥'])
      await stories.updateOne(
        { _id: s._id },
        { $addToSet: { views: me }, ...(reaction ? { $set: { ['feedback.' + me]: reaction } } : {}) },
      )
      io.to(s.author).emit('refresh', 'stories')
    }
    ok(res)
  })
  async function mentions(text, actor, post) {
    const handles = [...text.matchAll(/(?:^|\s)@([a-z0-9_]{3,24})\b/gi)].map((m) => m[1].toLowerCase())
    if (!handles.length) return
    for await (const p of users.find({ handle: { $in: handles } }).limit(12)) {
      if (
        (await posts.findOne({ _id: post, ...(await visible(p._id)) })) &&
        (await allowed(actor, p._id))
      )
        await notify(p._id, actor, 'mention', post)
    }
  }

  async function notify(to, actor, kind, post = '') {
    if (to === actor) return
    await notices.insertOne({ _id: id(), to, actor, kind, post, created: new Date(), read: false })
    io.to(to).emit('refresh', 'notifications')
  }
  app.get('/media/:name', async (req, res) => {
    const [{ deny, filter }, groups] = await Promise.all([
      access(req.me),
      rooms.distinct('_id', { members: req.me._id }),
    ])
    const name = req.params.name,
      url = '/media/' + name
    check(/^[a-f0-9-]+\.(jpg|png|gif|webp|mp4|webm)$/.test(name), 'Unavailable', 404)
    const findId = (collection, query) => collection.findOne(query, { projection: { _id: 1 } })
    const allowed = (
      await Promise.all([
        findId(messages, {
          'attachment.url': url,
          from: { $nin: deny },
          to: { $nin: deny },
          $or: [
            { group: true, thread: { $in: groups } },
            { group: { $ne: true }, from: req.me._id },
            { to: req.me._id },
          ],
        }),
        findId(users, { _id: { $nin: deny }, $or: [{ avatar: url }, { cover: url }] }),
        findId(posts, { 'media.url': url, ...filter }),
        findId(posts, { 'gallery.url': url, ...filter }),
        findId(stories, { 'media.url': url, expires: { $gt: new Date() }, ...filter }),
      ])
    ).some(Boolean)
    check(allowed, 'Unavailable', 404)
    if (name.startsWith('c-')) {
      check(cloud, 'Cloud storage unavailable', 503)
      const url = cloud.url(publicId(name) + path.extname(name), {
        secure: true,
        sign_url: true,
        type: 'authenticated',
        resource_type: resource(name),
      })
      const response = await fetch(url, {
        headers: req.headers.range ? { Range: req.headers.range } : {},
      })
      check(response.ok, 'Media unavailable', 404)
      res.status(response.status).set('Cache-Control', 'private, no-store')
      for (const k of ['content-type', 'content-range', 'content-length', 'accept-ranges'])
        if (response.headers.has(k)) res.set(k, response.headers.get(k))
      return Readable.fromWeb(response.body)
        .on('error', () => res.destroy())
        .pipe(res)
    }
    res.set('Cache-Control', 'private, no-store').sendFile(name, { root: uploads, cacheControl: false })
  })
  app.get('/api/state', async (req, res) => {
    const u = req.me,
      me = u._id
    const [deny, edges] = await Promise.all([blocked(me, u), links.find({ members: me }).toArray()])
    const contacts = edges
      .filter((e) => e.status === 'friends')
      .map((e) => e.members.find((x) => x !== me))
    const filter = await visible(me, deny, contacts)
    const [people, alerts, active, unread, recent, reportsList, blockedList, groups] = await Promise.all(
      [
        users
          .find(
            { _id: { $nin: deny } },
            {
              projection: {
                following: 1,
                name: 1,
                handle: 1,
                avatar: 1,
                cover: 1,
                location: 1,
                bio: 1,
                privacy: 1,
                created: 1,
              },
            },
          )
          .toArray(),

        notices
          .find({ to: me, actor: { $nin: deny } })
          .sort({ created: -1 })
          .limit(60)
          .toArray(),
        stories
          .find({ expires: { $gt: new Date() }, ...filter })
          .sort({ created: -1 })
          .toArray(),
        messages
          .aggregate([
            { $match: { to: me, from: { $nin: deny }, read: false } },
            { $group: { _id: '$from', count: { $sum: 1 } } },
          ])
          .toArray(),
        posts
          .find(filter, { projection: { text: 1 } })
          .sort({ created: -1 })
          .limit(100)
          .toArray(),
        admin(u) ? reports.find().sort({ created: -1 }).limit(100).toArray() : [],
        u.blocked?.length
          ? users.find({ _id: { $in: u.blocked } }, { projection: { name: 1 } }).toArray()
          : [],
        rooms.find({ members: me }).toArray(),
      ],
    )
    for (const s of active)
      if (s.author !== me) {
        delete s.views
        delete s.feedback
      }
    const relations = new Map(
      edges.map((l) => [
        l.members.find((x) => x !== me),
        l.status === 'friends' ? 'friends' : l.from === me ? 'sent' : 'received',
      ]),
    )
    const followers = new Map(people.map((p) => [p._id, []]))
    for (const person of people)
      for (const target of person.following || []) followers.get(target)?.push(person._id)
    for (const p of people) {
      p.followed = u.following?.includes(p._id) || false
      p.fans = followers.get(p._id)
      p.following = (p.following || []).filter((x) => !deny.includes(x))
      p.online = !!io.sockets.adapter.rooms.get(p._id)
      p.relation = p._id === me ? 'self' : relations.get(p._id) || 'none'
      const close = ['friends', 'self'].includes(p.relation)
      if (!close && p.privacy.profile === 'friends') {
        delete p.location
        delete p.bio
        p.limited = true
      }
      p.canRequest = p.privacy.requests === 'everyone'
      p.canMessage = p.privacy.messages === 'everyone' || close
      delete p.privacy
    }
    const tags = new Map()
    for await (const row of recent) {
      const seen = new Set()
      for (const [, tag] of row.text.matchAll(/(?:^|\s)#([\p{L}\p{N}_]{1,40})(?![\p{L}\p{N}_])/gu)) {
        const k = tag.toLowerCase()
        if (seen.has(k)) continue
        seen.add(k)
        if (!tags.has(k)) tags.set(k, [tag, 0])
        tags.get(k)[1]++
      }
    }
    const trends = [...tags.values()].sort((a, b) => b[1] - a[1]).slice(0, 10)
    res.json({
      me,
      verified: !!(u.verified || u.googleId),
      admin: admin(u),
      reports: reportsList,
      blocked: blockedList,
      groups,
      ice: env.ICE_SERVERS ? JSON.parse(env.ICE_SERVERS) : [],
      trends,
      email: u.email,
      privacy: u.privacy,
      saved: u.saved,
      people,
      alerts,
      stories: active,
      unread,
    })
  })
  app.get('/api/username/:handle', async (req, res) => {
    const handle = req.params.handle.toLowerCase()
    check(/^[a-z0-9_]{3,24}$/.test(handle), 'Invalid username.')
    const owner = await users.findOne({ handle }, { projection: { _id: 1 } })
    res.json({ available: !owner || owner._id === req.me._id })
  })
  app.patch('/api/profile', upload, async (req, res) => {
    const b = req.body,
      changes = {}
    if (req.file) {
      const part = choice(b.part, ['avatar', 'cover'])
      changes[part] = (await media(req.file, true)).url
      await users.updateOne({ _id: req.me._id }, { $set: changes })
      await discard(req.me[part])
    } else {
      if (b.handle !== undefined) {
        changes.handle = field(b.handle, 24, 3).toLowerCase()
        check(/^[a-z0-9_]+$/.test(changes.handle), 'Use letters, numbers and underscores only.')
      }
      changes.name = field(b.name, 60, 2)
      changes.bio = field(b.bio, 220)
      changes.location = field(b.location, 70)
      // The unique handle index also protects concurrent profile edits.
      try {
        await users.updateOne({ _id: req.me._id }, { $set: changes })
      } catch (error) {
        if (error.code === 11000) check(false, 'Username already exists. Choose another.', 409)
        throw error
      }
    }
    io.emit('refresh', 'people')
    ok(res)
  })
  app.patch('/api/privacy', async (req, res) => {
    const b = req.body
    const privacy = {
      profile: choice(b.profile, ['everyone', 'friends']),
      requests: choice(b.requests, ['everyone', 'nobody']),
      defaultAudience: choice(b.defaultAudience, audiences),
      messages: choice(b.messages, ['everyone', 'friends']),
    }
    await users.updateOne({ _id: req.me._id }, { $set: { privacy } })
    io.emit('refresh', 'people')
    ok(res)
  })
  app.post('/api/links/:person', async (req, res) => {
    const me = req.me._id,
      other = req.params.person,
      action = req.body.action
    const person = await users.findOne({ _id: other }),
      _id = pair(me, other)
    check(person && me !== other, 'Invalid member.')
    check(await allowed(me, other), 'Unavailable', 403)
    if (action === 'request') {
      check(person.privacy.requests === 'everyone', 'This member is not accepting requests.', 403)
      await links.insertOne({ _id, members: [me, other], from: me, status: 'pending' })
      await notify(other, me, 'request')
    } else if (action === 'accept') {
      const r = await links.updateOne(
        { _id, status: 'pending', from: other },
        { $set: { status: 'friends' } },
      )
      check(r.matchedCount, 'No pending request.')
      await notify(other, me, 'accept')
    } else {
      choice(action, ['cancel', 'decline', 'remove'])
      const r = await links.deleteOne({
        _id,
        ...(action === 'remove'
          ? { status: 'friends' }
          : { status: 'pending', from: action === 'cancel' ? me : other }),
      })
      check(r.deletedCount, 'This relationship has changed.')
    }
    if (action !== 'request')
      await notices.deleteMany({
        kind: 'request',
        to: { $in: [me, other] },
        actor: { $in: [me, other] },
      })
    io.to(me).to(other).emit('refresh', 'friends')
    ok(res)
  })
  app.get('/api/posts', async (req, res) => {
    const me = req.me._id,
      q = req.query
    const { filter, deny, contacts } = await access(req.me)
    if (q.feed === 'reels') filter.reel = true
    if (q.feed === 'following') filter.author = { $in: req.me.following || [] }
    if (q.author) {
      filter.author = field(q.author, 64, 1)
      if (q.section === 'posts') filter.reel = { $ne: true }
      if (q.section === 'reels') filter.reel = true
    }
    if (q.feed === 'friends') filter.author = { $in: [me, ...contacts] }
    if (q.feed === 'saved') filter._id = { $in: req.me.saved }
    if (q.post) filter._id = field(q.post, 64, 1)
    if (q.search)
      filter.text = { $regex: field(q.search, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
    const count = Math.max(10, Math.min(Number.parseInt(q.count) || 10, 200))
    const rows = await posts
      .find(filter)
      .sort({ created: -1, _id: 1 })
      .limit(count + 1)
      .toArray()
    for (const row of rows) {
      row.comments = row.comments.filter((c) => !deny.includes(c.author))
      row.likes = row.likes.filter((x) => !deny.includes(x))
      for (const x of deny) if (row.reactions) delete row.reactions[x]
    }
    res.json({ posts: rows.slice(0, count), more: rows.length > count })
  })
  app.post(
    '/api/posts',
    multer({ limits: { fileSize: maxMB * 1024 * 1024, files: 6, fields: 12, fieldSize: 16000 } }).array(
      'media',
      6,
    ),
    async (req, res) => {
      const b = req.body,
        text = field(b.text, 3000),
        feeling = field(b.feeling, 30)
      check(text || req.files.length || feeling, 'Write something or choose a file.')
      const audience = choice(b.audience, audiences)
      const gallery = []
      const reel = b.reel === 'yes'
      try {
        for (const file of req.files) gallery.push(await media(file))
        check(
          !reel || (gallery.length === 1 && gallery[0].kind === 'video'),
          'Choose one video for a reel.',
        )
      } catch (e) {
        await Promise.allSettled(gallery.map((m) => discard(m.url)))
        throw e
      }
      const p = {
        _id: id(),
        author: req.me._id,
        text,
        feeling,
        audience,
        reel,
        gallery,
        media: gallery[0] || null,
        created: new Date(),
        likes: [],
        comments: [],
      }
      await posts.insertOne(p)
      await mentions(text, p.author, p._id)
      broadcast(req, io, 'posts')
      res.json({ id: p._id, post: p })
    },
  )
  app.patch('/api/posts/:post', async (req, res) => {
    const text = field(req.body.text, 3000),
      audience = choice(req.body.audience, audiences)
    const p = await postFor(req.me._id, req.params.post)
    check(p.author === req.me._id, 'Only the author can edit this post.', 403)
    check(text || p.media || p.feeling, 'A post cannot be empty.')
    await posts.updateOne({ _id: p._id }, { $set: { text, audience, edited: true } })
    broadcast(req, io, 'posts')
    ok(res)
  })
  app.delete('/api/posts/:post', async (req, res) => {
    const p = await posts.findOneAndDelete({ _id: req.params.post, author: req.me._id })
    check(p, 'Post unavailable.', 404)
    await Promise.all([
      discard(p.media?.url),
      ...(p.gallery || []).slice(1).map((m) => discard(m.url)),
      notices.deleteMany({ post: p._id }),
      users.updateMany({ saved: p._id }, { $pull: { saved: p._id } }),
    ])
    broadcast(req, io, 'posts')
    ok(res)
  })
  app.post('/api/posts/:post/:action', async (req, res) => {
    const me = req.me._id,
      p = await postFor(me, req.params.post, req.me),
      action = req.params.action
    const op = req.body.on === true ? '$addToSet' : '$pull'
    if (action === 'save') {
      await users.updateOne({ _id: me }, { [op]: { saved: p._id } })
      broadcast(req, io.to(me), 'saved')
      return ok(res)
    }
    if (action === 'like') {
      const reaction = choice(req.body.reaction || '❤️', ['❤️', '👍', '😂', '😮', '😢', '😡'])
      const r = await posts.updateOne(
        { _id: p._id },
        {
          [op]: { likes: me },
          [req.body.on === true ? '$set' : '$unset']: { ['reactions.' + me]: reaction },
        },
      )
      if (r.modifiedCount && req.body.on === true) await notify(p.author, me, 'like', p._id)
    } else if (action === 'comment') {
      const comment = { _id: id(), author: me, text: field(req.body.text, 1000, 1), created: new Date() }
      await posts.updateOne({ _id: p._id }, { $push: { comments: comment } })
      await notify(p.author, me, 'comment', p._id)
      await mentions(comment.text, me, p._id)
    } else if (action === 'remove-comment') {
      const comment = p.comments.find((c) => c._id === req.body.comment)
      check(comment && (comment.author === me || p.author === me), 'Cannot delete this comment.', 403)
      await posts.updateOne({ _id: p._id }, { $pull: { comments: { _id: comment._id } } })
    } else check(false)
    broadcast(req, io, action === 'like' ? 'reactions' : 'posts')
    ok(res)
  })
  app.post('/api/stories', upload, async (req, res) => {
    check(req.file, 'Choose a photo or video.')
    const s = {
      _id: id(),
      author: req.me._id,
      audience: choice(req.body.audience, audiences),
      text: field(req.body.text, 140),
      media: await media(req.file),
      created: new Date(),
      expires: new Date(Date.now() + 86400000),
    }
    await stories.insertOne(s)
    broadcast(req, io, 'stories')
    ok(res)
  })
  app.delete('/api/stories/:story', async (req, res) => {
    const s = await stories.findOneAndDelete({ _id: req.params.story, author: req.me._id })
    check(s, 'Story unavailable.', 404)
    await discard(s.media.url)
    broadcast(req, io, 'stories')
    ok(res)
  })
  app.post('/api/notifications/read', async (req, res) => {
    await notices.updateMany({ to: req.me._id, read: false }, { $set: { read: true } })
    io.to(req.me._id).emit('refresh', 'notifications')
    ok(res)
  })
  app.get('/api/inbox', async (req, res) => {
    const me = req.me._id,
      deny = await blocked(me, req.me)
    res.json(
      await messages
        .aggregate([
          {
            $match: {
              group: { $ne: true },
              from: { $nin: deny },
              to: { $nin: deny },
              $or: [{ from: me }, { to: me }],
            },
          },
          { $sort: { created: -1 } },
          { $group: { _id: '$thread', last: { $first: '$$ROOT' } } },
          { $sort: { 'last.created': -1 } },
        ])
        .toArray(),
    )
  })
  app.get('/api/messages/:person', async (req, res) => {
    const me = req.me._id,
      other = req.params.person
    if (other.startsWith('g-')) {
      await group(me, other)
      return res.json(
        (
          await messages
            .find({ thread: other, group: true, from: { $nin: await blocked(me) } })
            .sort({ created: -1 })
            .limit(150)
            .toArray()
        ).reverse(),
      )
    }
    if (!(await allowed(me, other))) return res.json([])
    const rows = await messages
      .find({ thread: pair(me, other), $or: [{ to: me }, { from: me }] })
      .sort({ created: -1 })
      .limit(150)
      .toArray()
    res.json(rows.reverse())
  })
  app.post('/api/messages/:person/read', async (req, res) => {
    const r = await messages.updateMany(
      { from: req.params.person, to: req.me._id, read: false },
      { $set: { read: true } },
    )
    if (r.modifiedCount) io.to(req.me._id).to(req.params.person).emit('refresh', 'messages')
    ok(res)
  })
  app.post('/api/chat/:mid', async (req, res) => {
    const me = req.me._id,
      m = await messages.findOne({ _id: req.params.mid })
    check(m, 'Message unavailable')
    if (m.group) await group(me, m.thread)
    else check([m.to, m.from].includes(me), 'Unavailable', 403)
    if (req.body.remove) {
      check(m.from === me, 'Sender only', 403)
      await messages.deleteOne({ _id: m._id })
      await discard(m.attachment?.url)
    } else
      await messages.updateOne(
        { _id: m._id },
        { [m.hearts?.includes(me) ? '$pull' : '$addToSet']: { hearts: me } },
      )
    io.emit('refresh', 'messages')
    ok(res)
  })
  app.post('/api/messages/:person', upload, async (req, res) => {
    const me = req.me._id,
      to = req.params.person,
      person = await users.findOne({ _id: to })
    check(await allowed(me, to), 'Unavailable', 403)
    check(person && me !== to, 'Invalid recipient.')
    check(
      person.privacy.messages === 'everyone' || (await friends(me)).includes(to),
      'Only friends can message this member.',
      403,
    )
    await messages.insertOne({
      _id: id(),
      thread: pair(me, to),
      from: me,
      to,
      ...(await chatData(req)),
      read: false,
      created: new Date(),
    })
    io.to(me).to(to).emit('refresh', 'messages')
    ok(res)
  })
}