import dotenv from 'dotenv'
import { randomBytes, randomUUID } from 'node:crypto'
import path from 'node:path'
import { MongoClient } from 'mongodb'
dotenv.config({ quiet: true })
export const env = process.env,
  production = env.NODE_ENV === 'production',
  demo = process.argv.includes('--demo')
export const port = Number(env.PORT || 3000),
  origin = new URL(env.APP_URL || 'http://localhost:' + port).origin
export const secret = env.JWT_SECRET || randomBytes(48).toString('hex')
if (production && (demo || !env.JWT_SECRET || !origin.startsWith('https://') || !env.SMTP_HOST))
  throw Error('Production requires HTTPS APP_URL, JWT_SECRET, SMTP_HOST and demo disabled.')
if (secret.length < 32)
  throw Error('Set JWT_SECRET to at least 32 random characters. Run npm run secret.')
export const uploads = path.resolve(env.UPLOAD_DIR || 'uploads', demo ? 'demo' : 'members')
export const maxMB = Number(env.MAX_UPLOAD_MB || 25)
export const client = new MongoClient(env.MONGODB_URI || 'mongodb://127.0.0.1:27017/grove', {
  serverSelectionTimeoutMS: 6000,
})
const normal = client.db()
export const db = demo ? client.db(normal.databaseName + '_demo') : normal
export const [users, links, posts, stories, messages, notices, sessions] = [
  'users',
  'links',
  'posts',
  'stories',
  'messages',
  'notices',
  'sessions',
].map((n) => db.collection(n))
export const id = randomUUID
export function check(ok, message = 'Invalid input', status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status, expose: true })
}
export function field(v, max, min = 0) {
  const s = typeof v === 'string' ? v.trim() : ''
  check(s.length >= min && s.length <= max, 'Please enter ' + min + '–' + max + ' characters.')
  return s
}
export const pair = (a, b) => [a, b].sort().join(':')
export function member(name, handle, email) {
  return {
    _id: id(),
    name,
    handle,
    email,
    created: new Date(),
    bio: '',
    location: '',
    avatar: '',
    cover: '',
    privacy: {
      profile: 'everyone',
      requests: 'everyone',
      defaultAudience: 'public',
      messages: 'friends',
    },
    saved: [],
  }
}
export async function init() {
  await client.connect()
  await Promise.all([
    users.createIndex({ email: 1 }, { unique: true }),
    users.createIndex({ handle: 1 }, { unique: true }),
    users.createIndex({ googleId: 1 }, { unique: true, sparse: true }),
    sessions.createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
    posts.createIndex({ created: -1 }),
    posts.createIndex({ author: 1, created: -1 }),
    links.createIndex({ members: 1 }),
    stories.createIndex({ expires: 1 }),
    notices.createIndex({ to: 1, created: -1 }),
    messages.createIndex({ thread: 1, created: -1 }),
    messages.createIndex({ to: 1, read: 1 }),
  ])
}
