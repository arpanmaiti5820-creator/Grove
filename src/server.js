import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import cookieParser from 'cookie-parser'
import { Server } from 'socket.io'
import { createServer } from 'node:http'
import path from 'node:path'
import fs from 'node:fs/promises'
import { port, env, origin, production, demo, init, check, uploads, client, maxMB } from './config.js'
import { auth, identify, requireLogin } from './auth.js'
import { social, cleanup } from './social.js'
import { seed } from './seed.js'

const app = express();

if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}
const  server = createServer(app)
const io = new Server(server, {
  allowRequest: (req, cb) => cb(null, !req.headers.origin || req.headers.origin === origin),
})
const parse = cookieParser()
io.use(async (socket, next) => {
  try {
    const req = socket.request
    parse(req, {}, () => {})
    const u = await identify(req)
    if (!u) return next(Error('Sign in required'))
    socket.data.user = u._id
    next()
  } catch {
    next(Error('Session unavailable'))
  }
})
io.on('connection', (socket) => {
  socket.join([socket.data.user, 'session:' + socket.request.sid])
  const timer = setInterval(() => {
    if (socket.request.expires <= new Date()) socket.disconnect(true)
  }, 30000)
  socket.on('disconnect', () => clearInterval(timer))
})
if (+env.TRUST_PROXY_HOPS) app.set('trust proxy', +env.TRUST_PROXY_HOPS)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'blob:', 'data:'],
        'media-src': ["'self'", 'blob:'],
        'connect-src': ["'self'", origin.replace(/^http/, 'ws')],
        'upgrade-insecure-requests': production ? [] : null,
      },
    },
    strictTransportSecurity: production,
  }),
)
for (const font of ['inter', 'manrope'])
  app.get('/' + font + '.woff2', (req, res) =>
    res.sendFile(
      path.resolve(
        'node_modules/@fontsource-variable/' + font + '/files/' + font + '-latin-wght-normal.woff2',
      ),
    ),
  )
app.get('/icons.js', (req, res) =>
  res.sendFile(path.resolve('node_modules/lucide/dist/umd/lucide.min.js')),
)
app.use(express.static('public'))
app.use(parse, express.json({ limit: '40kb' }))
app.use(
  '/api',
  (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      check(req.headers.origin === origin, 'Origin mismatch. Open ' + origin, 403)
      req.body ??= {}
    }
    next()
  },
  rateLimit({ limit: 400, windowMs: 60000, message: { error: 'Please slow down.' } }),
)
auth(app, io)
app.use(['/api', '/media'], requireLogin)
social(app, io)
app.use((req, res) => res.status(404).json({ error: 'Not found.' }))
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  if (err.code === 11000)
    return res.status(409).json({ error: 'Email, username or connection already exists.' })
  if (err.name === 'MulterError')
    return res.status(400).json({ error: 'Check the attachment. Maximum ' + maxMB + ' MB.' })
  if ((err.status && err.status < 500) || err.expose)
    return res.status(err.status).json({ error: err.expose ? err.message : 'Invalid request.' })
  console.error(err.name, err.code || 'Server error')
  res.status(500).json({ error: 'Something went wrong. Please try again.' })
})
try {
  await init()
  await fs.mkdir(uploads, { recursive: true })
  if (demo) await seed()
  const prune = () => cleanup().catch(() => console.error('Could not remove expired stories.'))
  prune()
  setInterval(prune, 600000).unref()
  server.listen(port, demo ? '127.0.0.1' : env.HOST || '127.0.0.1', () =>
    console.log('Grove' + (demo ? ' demo' : '') + ' at ' + origin),
  )
} catch (e) {
  console.error('Could not start Grove. Check MongoDB, permissions and .env.', e.name, e.code || '')
  await client.close()
  process.exitCode = 1
}
