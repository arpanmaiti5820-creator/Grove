import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { createHash, randomBytes } from 'node:crypto'
import { OAuth2Client } from 'google-auth-library'
import nodemailer from 'nodemailer'
import { rateLimit } from 'express-rate-limit'
import {
  env,
  origin,
  production,
  demo,
  secret,
  users,
  member,
  id,
  field,
  check,
  sessions,
  maxMB,
} from './config.js'

const cookie = {
  httpOnly: true,
  secure: production || origin.startsWith('https:'),
  sameSite: 'lax',
  path: '/',
}
const key = demo ? 'grove_demo' : 'grove'
const google =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? new OAuth2Client(
        env.GOOGLE_CLIENT_ID,
        env.GOOGLE_CLIENT_SECRET,
        env.GOOGLE_REDIRECT_URI || origin + '/api/auth/google/callback',
      )
    : null
const mail = env.SMTP_HOST
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: Number(env.SMTP_PORT || 587),
      secure: env.SMTP_SECURE === 'true',
      ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
    })
  : null
const random = () => randomBytes(32).toString('hex')
const digest = (s) => createHash('sha256').update(s).digest('hex')
function email(v) {
  const e = field(v, 254, 5).toLowerCase()
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e), 'Enter a valid email address.')
  return e
}
function password(v) {
  check(
    typeof v === 'string' && v.length >= 8 && Buffer.byteLength(v) <= 72,
    'Use at least 8 characters and at most 72 bytes.',
  )
  return bcrypt.hash(v, 12)
}
async function issue(res, u) {
  const sid = id(),
    token = jwt.sign({ sub: u._id, sid }, secret, { expiresIn: env.JWT_EXPIRES_IN || '7d' })
  const expires = new Date(jwt.decode(token).exp * 1000)
  await sessions.insertOne({ _id: sid, user: u._id, expires })
  res.cookie(key, token, { ...cookie, expires })
}
export async function identify(req) {
  let claims
  try {
    claims = jwt.verify(req.cookies[key], secret, { algorithms: ['HS256'] })
  } catch {
    return
  }
  const session = await sessions.findOne({
    _id: claims.sid,
    user: claims.sub,
    expires: { $gt: new Date() },
  })
  if (session) {
    req.sid = session._id
    req.expires = session.expires
    return users.findOne({ _id: claims.sub })
  }
}
export async function requireLogin(req, res, next) {
  req.me = await identify(req)
  check(req.me, 'Please sign in again.', 401)
  next()
}
export function auth(app, io) {
  const limit = rateLimit({
    windowMs: 15 * 60000,
    limit: 35,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many attempts. Try again later.' },
  })
  app.get('/api/config', async (req, res) =>
    res.json({ google: !!google, demo, maxMB, signedIn: !!(await identify(req)) }),
  )
  app.use('/api/auth', limit)
  app.post('/api/auth/register', async (req, res) => {
    const b = req.body,
      handle = field(b.handle, 24, 3).toLowerCase()
    check(/^[a-z0-9_]+$/.test(handle), 'Username can contain letters, numbers and underscores.')
    const u = member(field(b.name, 60, 2), handle, email(b.email))
    u.hash = await password(b.password)
    await users.insertOne(u)
    await issue(res, u)
    io.emit('refresh', 'people')
    res.json({ ok: true })
  })
  app.post('/api/auth/login', async (req, res) => {
    const u = await users.findOne({ email: email(req.body.email) })
    check(
      u?.hash &&
        typeof req.body.password === 'string' &&
        (await bcrypt.compare(req.body.password, u.hash)),
      'Incorrect email or password.',
      401,
    )
    await issue(res, u)
    res.json({ ok: true })
  })
  if (demo)
    app.post('/api/auth/demo', async (req, res) => {
      const u = await users.findOne({ _id: 'alex' })
      await issue(res, u)
      res.json({ ok: true })
    })
  app.post('/api/auth/logout', async (req, res) => {
    if (await identify(req)) {
      await sessions.deleteOne({ _id: req.sid })
      io.in('session:' + req.sid).disconnectSockets(true)
    }
    res.clearCookie(key, cookie).json({ ok: true })
  })
  app.get('/api/auth/google', (req, res) => {
    check(google, 'Google sign-in needs credentials in .env.', 503)
    const state = random()
    res.cookie('grove_state', state, { ...cookie, maxAge: 600000 })
    res.redirect(
      google.generateAuthUrl({ scope: ['openid', 'email', 'profile'], state, prompt: 'select_account' }),
    )
  })
  app.get('/api/auth/google/callback', async (req, res) => {
    const { code, state } = req.query
    res.clearCookie('grove_state', cookie)
    if (!google || !code || typeof code !== 'string' || !state || state !== req.cookies.grove_state)
      return res.redirect('/?auth=failed')
    try {
      const { tokens } = await google.getToken(code)
      const t = await google.verifyIdToken({ idToken: tokens.id_token, audience: env.GOOGLE_CLIENT_ID })
      const p = t.getPayload()
      check(p.email_verified && p.sub)
      let u = await users.findOne({ googleId: p.sub })
      if (!u) {
        const e = email(p.email)
        if (await users.findOne({ email: e })) return res.redirect('/?auth=existing')
        u = member((p.name || e.split('@')[0]).slice(0, 60), 'user_' + random().slice(0, 10), e)
        u.googleId = p.sub
        await users.insertOne(u)
        io.emit('refresh', 'people')
      }
      await issue(res, u)
      res.redirect('/')
    } catch {
      res.redirect('/?auth=failed')
    }
  })
  app.post(
    '/api/auth/forgot',
    rateLimit({ windowMs: 900000, limit: 6, message: { error: 'Please wait before trying again.' } }),
    async (req, res) => {
      const e = email(req.body.email)
      const token = random(),
        minutes = Number(env.RESET_MINUTES || 20)
      const result = await users.updateOne(
        { email: e, hash: { $exists: true } },
        { $set: { reset: digest(token), resetUntil: new Date(Date.now() + minutes * 60000) } },
      )
      res.json({ ok: true, local: !mail })
      if (result.matchedCount) {
        const url = origin + '/#reset/' + token
        if (!mail && !production) console.log('Development reset link:', url)
        else if (mail)
          mail
            .sendMail({
              from: env.MAIL_FROM,
              to: e,
              subject: 'Reset your Grove password',
              text:
                'Open this link within ' +
                minutes +
                ' minutes to reset your password:\n' +
                url +
                '\nIf you did not request this, ignore this email.',
            })
            .catch(() => console.error('Password reset delivery failed. Check SMTP configuration.'))
      }
    },
  )
  app.post('/api/auth/reset', async (req, res) => {
    const hash = await password(req.body.password)
    const u = await users.findOneAndUpdate(
      { reset: digest(field(req.body.token, 64, 64)), resetUntil: { $gt: new Date() } },
      { $set: { hash }, $unset: { reset: '', resetUntil: '' } },
    )
    check(u, 'This reset link has expired or was already used.')
    await sessions.deleteMany({ user: u._id })
    io.in(u._id).disconnectSockets(true)
    res.clearCookie(key, cookie).json({ ok: true })
  })
}
