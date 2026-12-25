'use strict'
const $ = (s) => document.querySelector(s),
  app = $('#app'),
  modal = $('#modal')
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (name, size = 20) =>
  `<i data-lucide="${name}" width="${size}" height="${size}" aria-hidden="true"></i>`
const icons = (root = document) => lucide.createIcons({ root, attrs: { 'stroke-width': 1.85 } })
const brand = `<a class="brand" href="#home"><img alt="" src="/mark.svg">Grove</a>`
const button = (action, label, cls = '', key = '', title = '') =>
  `<button type="button" class="${cls}" data-do="${action}" data-key="${esc(key)}" ${title ? `title="${esc(title)}" aria-label="${esc(title)}"` : ''}>${label}</button>`
const circle = (action, symbol, title, key = '') => button(action, icon(symbol), 'icon', key, title)
const dark = () => document.documentElement.dataset.theme === 'dark'
const theme = () => circle('theme', dark() ? 'sun' : 'moon', dark() ? 'Light mode' : 'Dark mode')
const stamp = (date) => {
  const s = Math.max(0, (Date.now() - Date.parse(date)) / 1000)
  return s < 60
    ? 'Just now'
    : s < 3600
      ? Math.floor(s / 60) + 'm'
      : s < 86400
        ? Math.floor(s / 3600) + 'h'
        : s < 604800
          ? Math.floor(s / 86400) + 'd'
          : new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
let toastTimer
function toast(text) {
  const box = modal.open ? $('#feedback') : $('#toast')
  box.textContent = text
  box.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => box.classList.remove('show'), 3500)
}
async function api(url, body, method = body ? 'POST' : 'GET') {
  const form = body instanceof FormData
  const r = await fetch('/api/' + url, {
    method,
    headers: {
      ...(!form && body ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' && socket?.id ? { 'X-Grove-Socket': socket.id } : {}),
    },
    body: form ? body : JSON.stringify(body),
  })
  const v = await r.json().catch(() => ({ error: 'Grove is unavailable.' }))
  if (r.status === 401 && state && !url.startsWith('auth/')) {
    state = null
    socket?.disconnect()
    closeModal()
    authScreen()
  }
  if (!r.ok) throw Error(v.error || 'Please try again.')
  return v
}
let config,
  state,
  me,
  socket,
  users = {},
  feed = [],
  more = false,
  opened = new Set(),
  count = 10,
  stream = 'all',
  friendsTab = 'friends',
  objectURL
let page = 'home',
  key = '',
  generation = 0,
  chat = [],
  inbox = [],
  timer,
  allTags = []
const profile = (p) => '#profile/' + p._id
const first = (p) => esc(p.name.split(' ')[0])
const avatar = (p, size = '') =>
  p.avatar
    ? `<img src="${esc(p.avatar)}" class="avatar ${size}" alt="">`
    : `<span class="avatar fallback ${size}">${esc(Array.from(p.name)[0].toUpperCase())}</span>`
const nameLink = (p) => `<a class="name" href="${profile(p)}">${esc(p.name)}</a>`
const face = (p) => `<a href="${profile(p)}" aria-label="${esc(p.name)}">${avatar(p)}</a>`
const badge = (n) => (n ? `<b class="badge">${n > 99 ? '99+' : n}</b>` : '')
const empty = (i, h, t = '') =>
  `<div class="empty card">${icon(i, 31)}<h3>${h}</h3>${t ? `<p>${t}</p>` : ''}</div>`
const input = (label, name, type = 'text', val = '', extra = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(val)}" ${extra}></label>`
function select(name, opts, current) {
  return `<select name="${name}" aria-label="${name}">${Object.entries(opts)
    .map(([k, v]) => `<option value="${k}" ${k === current ? 'selected' : ''}>${v}</option>`)
    .join('')}</select>`
}
const audiences = { public: 'Everyone', friends: 'Friends', private: 'Only me' }
const audience = (v) => select('audience', audiences, v || state.privacy.defaultAudience)
const visibility = { public: 'globe-2', friends: 'users', private: 'lock-keyhole' }
const googleLogo =
  '<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285f4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5 5 0 0 1-2.2 3.28v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.05z"/><path fill="#34a853" d="M12 23c2.97 0 5.46-.98 7.29-2.7l-3.57-2.76a6.6 6.6 0 0 1-10-3.47H2.03v2.84A11 11 0 0 0 12 23"/><path fill="#fbbc05" d="M5.72 14.07a6.6 6.6 0 0 1 0-4.14V7.09H2.03a11 11 0 0 0 0 9.82z"/><path fill="#ea4335" d="M12 5.38c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.56 10.56 0 0 0 12 1a11 11 0 0 0-9.97 6.09l3.69 2.84A6.6 6.6 0 0 1 12 5.38"/></svg>'
function authScreen(mode = 'login') {
  const register = mode === 'register',
    login = mode === 'login',
    reset = mode === 'reset',
    forgot = mode === 'forgot'
  const [heading, subtitle, cta] = {
    login: ['Welcome back', 'Sign in to catch up with your people.', 'Sign in'],
    register: ['Join Grove', 'Create your personal profile.', 'Create account'],
    forgot: ['Forgot your password?', 'Enter your email to request a reset link.', 'Send reset link'],
    reset: ['Choose a password', 'Use at least 8 characters.', 'Save password'],
  }[mode]
  app.innerHTML = `<main class="auth"><section class="scene">${brand}<div><h1>Closer to<br>your people.</h1><p>A space to share everyday moments with friends.</p></div>
 <small>${icon('map-pin', 16)} Lago di Braies, Italy</small></section>
 <section class="entry"><div class="authTop">${brand}${theme()}</div><form data-form="${mode}" class="stack">
 <div><h2>${heading}</h2><p>${subtitle}</p></div>
 ${register ? input('Full name', 'name', 'text', '', 'required minlength="2" maxlength="60" autocomplete="name"') + input('Username', 'handle', 'text', '', 'required pattern="[a-zA-Z0-9_]{3,24}" placeholder="yourname"') : ''}
 ${reset ? '' : input('Email address', 'email', 'email', '', 'required placeholder="you@example.com" autocomplete="email"')}
 ${forgot ? '' : `<div class="password">${input(reset ? 'New password' : 'Password', 'password', 'password', '', `required minlength="8" maxlength="72" autocomplete="${login ? 'current' : 'new'}-password" placeholder="${login ? 'Enter your password' : 'At least 8 characters'}"`)}${circle('reveal', 'eye', 'Show password')}</div>`}
 ${login ? button('forgot', 'Forgot password?', 'link right') : ''}
 <button class="primary">${cta} ${icon('arrow-right', 17)}</button>
 ${login || register ? `<div class="divider">or</div>${button('google', googleLogo + 'Continue with Google', 'outline')}${config.demo ? button('demo', 'Explore demo feed', 'soft') : ''}` : ''}
 <div class="footnote">${login ? 'New to Grove? ' + button('register', 'Create an account', 'link') : register ? 'Already a member? ' + button('login', 'Sign in', 'link') : button('login', 'Back to sign in', 'link')}</div>
 </form></section></main>`
  icons()
}
const tabs = [
  ['home', 'house', 'Home'],
  ['explore', 'compass', 'Explore'],
  ['friends', 'users', 'Friends'],
  ['messages', 'message-circle', 'Messages'],
  ['notifications', 'bell', 'Notifications'],
  ['reels', 'clapperboard', 'Reels'],
  ['saved', 'bookmark', 'Saved'],
  ['settings', 'settings', 'Settings'],
]
const unread = () => state.unread.reduce((n, u) => n + u.count, 0)
const alerts = () => state.alerts.filter((n) => !n.read).length
const people = () => state.people.filter((p) => p._id !== me._id)
const byRelation = (r) => people().filter((p) => p.relation === r)
const suggestions = () => byRelation('none').filter((p) => p.canRequest)
function navigation() {
  const counts = { notifications: alerts(), friends: byRelation('received').length, messages: unread() }
  const nav = (items) =>
    items
      .map(
        ([id, i, t]) =>
          `<a title="${t}" aria-label="${t}" href="#${id}" class="navitem ${id === page ? 'active' : ''}">${icon(i, 21)}<span>${t}</span>${badge(counts[id])}</a>`,
      )
      .join('')
  return `<header><div class="wrap top">${brand}
 <form data-form="search" class="search">${icon('search', 19)}<input aria-label="Search Grove" type="search" name="q" maxlength="80" placeholder="Search Grove" value="${page === 'search' ? esc(key) : ''}"></form>
 <div class="tools">${theme()}<a href="#messages" aria-label="Messages" class="icon">${icon('message-circle')}${badge(unread())}</a><a href="#notifications" class="icon topBell" aria-label="Notifications">${icon('bell')}${badge(alerts())}</a>
 <a class="account" href="${profile(me)}" aria-label="My profile">${avatar(me, 'sm')}</a></div></div></header>
 <nav class="mobile">${nav([tabs[0], tabs[5], ...tabs.slice(1, 4)])}<a href="${profile(me)}" aria-label="My profile" class="navitem myProfile ${page === 'profile' && key === me._id ? 'active' : ''}">${avatar(me, 'sm')}</a></nav>
 <div class="wrap layout"><aside class="left"><a class="identity" href="${profile(me)}">${avatar(me, 'lg')}<div><h3>${esc(me.name)}</h3><small>@${esc(me.handle)}</small></div></a>
 <nav>${nav(tabs)}</nav>${button('create', icon('plus') + 'Create', 'primary create')}
 </aside><main id="main"></main><aside id="right"></aside></div>`
}
function relationship(p, compact = false) {
  const b = (a, s, c = 'soft') => button('friend', s, c, p._id + '|' + a)
  if (p.relation === 'self') return button('edit-profile', 'Edit profile', 'outline')
  if (p.relation === 'friends') return b('remove', 'Unfriend', 'outline')
  if (p.relation === 'received')
    return `<div class="flex">${b('accept', 'Accept', 'primary')}${b('decline', 'Decline', 'outline')}</div>`
  if (p.relation === 'sent') return b('cancel', 'Cancel request', 'outline')
  return p.canRequest
    ? compact
      ? button('friend', icon('user-plus', 18), 'soft icon', p._id + '|request', 'Add friend')
      : b('request', icon('user-plus', 16) + 'Add friend')
    : ''
}
function personRow(p, compact = false, action = relationship(p, compact)) {
  return `<div class="row">${face(p)}<div class="grow">${nameLink(p)}<small>@${esc(p.handle)}</small></div>${action}</div>`
}
function sidebar() {
  const rec = suggestions().slice(0, 3)
  const contacts = byRelation('friends').slice(0, 4)
  return `${rec.length ? `<section class="card panel"><div class="heading"><h3>People you may know</h3><a class="link" href="#friends/discover">See all</a></div>${rec.map((p) => personRow(p, true)).join('')}</section>` : ''}
 ${
   allTags.length
     ? `<section class="card panel"><div class="heading"><h3>Trending now</h3>${icon('trending-up', 19)}</div>${allTags
         .slice(0, 5)
         .map(
           ([tag, n], i) =>
             `<a class="trend" href="#search/${encodeURIComponent('#' + tag)}"><span>0${i + 1}</span><strong>#${esc(tag)}</strong><small>${n} post${n === 1 ? '' : 's'}</small></a>`,
         )
         .join('')}</section>`
     : ''
 }
 ${contacts.length ? `<section class="card panel"><div class="heading"><h3>Friends</h3><a href="#friends" class="link">See all</a></div>${contacts.map((p) => personRow(p, true, `<a class="icon" aria-label="Message ${esc(p.name)}" href="#messages/${p._id}">${icon('message-circle', 18)}</a>`)).join('')}</section>` : ''}
 <footer>© ${new Date().getFullYear()} Grove · <a href="#settings">Privacy settings</a></footer>`
}
function storyStrip() {
  const s = state.stories.filter((t) => Date.parse(t.created) > Date.now() - 86400000)
  return `<div class="storyWrap"><section class="stories" aria-label="Stories">${button('new-story', `<img class="back" src="${me.cover || me.avatar || '/assets/forest.jpg'}" alt=""><span class="storyplus">${icon('plus', 21)}</span><strong>Your story</strong>`, 'story add')}
 ${s.map((t) => `<button class="story" data-do="story" data-key="${t._id}">${t.media.kind === 'image' ? `<img class="back" src="${t.media.url}" alt="">` : `<video class="back" src="${t.media.url}" muted preload="metadata"></video>`}${avatar(users[t.author], 'sm')}<strong>${first(users[t.author])}</strong></button>`).join('')}
 ${!s.length ? '<p>Share a photo or video with friends for 24 hours.</p>' : ''}</section>${s.length >= 5 ? circle('story-scroll', 'chevron-right', 'More stories') : ''}</div>`
}
function composer() {
  return `<section class="card composer"><div class="flex">${face(me)}${button('compose', `What's on your mind, ${first(me)}?`, 'prompt')}</div>
 <div class="actions">${button('compose', icon('image', 18) + 'Photo', '', 'image')}${button('compose', icon('video', 19) + 'Video', '', 'video')}${button('compose', icon('smile', 18) + 'Feeling', '', 'feeling')}${button('create', icon('plus', 16) + 'Create', 'primary')}</div></section>`
}
function media(m, zoom = false) {
  if (!m) return ''
  return m.kind === 'video'
    ? `<video controls playsinline preload="${page === 'reels' ? 'none' : 'metadata'}" src="${m.url}"></video>`
    : `<img loading="lazy" decoding="async" ${zoom ? 'data-do="zoom" tabindex="0" role="button"' : ''} alt="Shared photo" src="${m.url}">`
}
function rich(text) {
  return esc(text)
    .replace(/(^|\s)@([a-z0-9_]{3,24})\b/gi, (m, sp, h) => {
      const u = state.people.find((x) => x.handle === h.toLowerCase())
      return u ? sp + `<a class="tag" href="${profile(u)}">@${h}</a>` : m
    })
    .replace(
      /(^|\s)#([\p{L}\p{N}_]+)/gu,
      (_, space, tag) =>
        space + `<a class="tag" href="#search/${encodeURIComponent('#' + tag)}">#${tag}</a>`,
    )
}
function reactionBar(p) {
  const liked = p.likes.includes(me._id),
    saved = state.saved.includes(p._id)
  const action = (a, i, t, n = '', c = '') => button(a, icon(i, 20) + n, 'postAction ' + c, p._id, t)
  return ` <div class="reactions">${action('like', 'heart', liked ? 'Unlike' : 'Like', (liked ? p.reactions?.[me._id] || '' : '') + (p.likes.length || 'Like'), liked ? 'liked' : '')}${circle('react', 'smile-plus', 'Choose reaction', p._id)}${action('comments', 'message-circle', 'Comments', p.comments.length || 'Comment')}${action('share', 'send', 'Share post')}${action('save', 'bookmark', saved ? 'Unsave' : 'Save', '', saved ? 'saved' : '')}</div>`
}

// Serialize rapid clicks per control. Keep the last confirmed value for rollback.
let activeSnapshot = null
const mutations = new Map()
function renderBar(post) {
  const bar = document.getElementById('post-' + post._id)?.querySelector('.reactions')
  if (!bar) return
  const template = document.createElement('template')
  template.innerHTML = reactionBar(post).trim()
  icons(template.content)
  const active = bar.contains(document.activeElement) ? document.activeElement.dataset.do : null
  const next = template.content.firstElementChild
  bar.replaceWith(next)
  if (active) next.querySelector('[data-do="' + active + '"]')?.focus({ preventScroll: true })
}
function applyChoice(change, value, paint = true) {
  const { id, action } = change
  const post = feed.find((item) => item._id === id)
  if (action === 'save') {
    state.saved = state.saved.filter((x) => x !== id)
    if (value) state.saved.push(id)
  } else if (post) {
    post.likes = post.likes.filter((x) => x !== me._id)
    post.reactions ??= {}
    if (value) {
      post.likes.push(me._id)
      post.reactions[me._id] = value
    } else delete post.reactions[me._id]
  }
  if (paint && post) renderBar(post)
}
async function choose(post, action, reaction) {
  if (!post) return
  const id = post._id,
    token = action + id
  const current =
    action === 'save'
      ? state.saved.includes(id)
      : post.likes.includes(me._id)
        ? post.reactions?.[me._id] || '❤️'
        : false
  const value = action === 'save' ? !current : reaction || (current ? false : '❤️')
  const pending = mutations.get(token)
  const change = pending || { id, action, confirmed: current }
  change.desired = value
  activeSnapshot?.set(token, change)
  applyChoice(change, value)
  if (pending) return
  mutations.set(token, change)
  try {
    while (change.confirmed !== change.desired) {
      const sent = change.desired
      await api('posts/' + id + '/' + action, {
        on: !!sent,
        reaction: action === 'like' ? sent : undefined,
      })
      change.confirmed = sent
    }
    if (action === 'save') {
      toast(change.confirmed ? 'Post saved' : 'Removed from saved')
      if (page === 'saved' && !change.confirmed) {
        feed = feed.filter((x) => x._id !== id)
        draw()
      }
    }
  } catch (error) {
    change.desired = change.confirmed
    if (state) applyChoice(change, change.confirmed)
    throw error
  } finally {
    mutations.delete(token)
  }
}
function postCard(p) {
  const user = users[p.author],
    open = opened.has(p._id) || page === 'post'
  return `<article class="card post" id="post-${p._id}"><div class="postTop row">${face(user)}<div class="grow">${nameLink(user)}${p.feeling ? ' <span>is feeling ' + esc(p.feeling) + '</span>' : ''}<small>${stamp(p.created)} ${p.edited ? '· Edited ' : ''}· <span title="${audiences[p.audience]}">${icon(visibility[p.audience], 13)}</span></small></div>${circle('post-options', 'ellipsis', 'Post options', p._id)}</div>
 ${p.text ? `<p class="body">${rich(p.text)}</p>` : ''}${p.media ? `<div class="postMedia">${gallery(p)}</div>` : ''}
 ${reactionBar(p)}
 ${
   open
     ? `<div class="comments">${p.comments.map((c) => `<div class="row">${face(users[c.author])}<div class="grow"><div>${nameLink(users[c.author])} <small>${stamp(c.created)}</small></div><p>${rich(c.text)}</p></div>${[p.author, c.author].includes(me._id) ? circle('del-comment', 'x', 'Delete comment', p._id + '|' + c._id) : ''}</div>`).join('')}
 <form data-form="comment" data-id="${p._id}" class="flex">${avatar(me, 'sm')}<input name="text" maxlength="1000" placeholder="Write a comment…" aria-label="Write a comment" required><button aria-label="Send comment" class="icon soft">${icon('send', 17)}</button></form></div>`
     : ''
 }</article>`
}

let profileSection = 'posts'
function profileTabs(p) {
  if (!p) return ''
  return `<div class="profileTabs" aria-label="Profile content">
 ${tabsRow({ posts: icon('grid-3x3', 18) + 'Posts', reels: icon('clapperboard', 18) + 'Reels' }, profileSection, 'profile-tab')}
 ${p._id === me._id ? button('create', icon('plus', 17) + 'Create', 'soft') : ''}</div>`
}
function profileView(p) {
  if (!p) return empty('user-round', 'Member unavailable')
  const self = p._id === me._id
  return `<section class="card profile"><div class="cover">${p.cover ? `<img src="${p.cover}" alt="">` : ''}${self ? circle('picture', 'camera', 'Change cover', 'cover') : ''}</div>
 <div class="info"><div class="flex"><div class="portrait">${avatar(p, 'xl')}${self ? circle('picture', 'camera', 'Change photo', 'avatar') : ''}</div><div class="profileActions">${!self && p.canMessage ? `<a class="icon outline" href="#messages/${p._id}" aria-label="Message">${icon('message-circle')}</a>` : ''}${relationship(p)}${self ? circle('account', 'menu', 'Account menu') : ''}</div></div>
 <h2>${esc(p.name)}</h2><small>@${esc(p.handle)}</small>
 ${p.bio ? `<p>${esc(p.bio)}</p>` : ''}${p.location ? `<small>${icon('map-pin', 15)} ${esc(p.location)}</small>` : ''}
 ${identityExtra(p)}${p.limited ? '<small>Only friends can see this member’s bio and location.</small>' : ''}</div></section>`
}
function tabsRow(options, value, action) {
  return `<div class="tabs">${Object.entries(options)
    .map(([k, v]) => button(action, v, k === value ? 'active' : '', k))
    .join('')}</div>`
}
const peopleList = (list) =>
  list.length
    ? `<div class="card panel people">${list.map((p) => personRow(p)).join('')}</div>`
    : empty('users', 'No people here yet')
function friendView() {
  const list = friendsTab === 'discover' ? byRelation('none') : byRelation(friendsTab)
  return `<h2>Friends</h2>${tabsRow({ friends: 'My friends', received: 'Requests ' + (byRelation('received').length || ''), sent: 'Sent', discover: 'Discover' }, friendsTab, 'friends-tab')}${peopleList(list)}`
}
function notifications() {
  const labels = {
    follow: 'started following you.',
    mention: 'mentioned you.',
    request: 'sent you a friend request.',
    accept: 'accepted your friend request.',
    like: 'liked your post.',
    comment: 'commented on your post.',
  }
  return `<div class="heading"><h2>Notifications</h2>${alerts() ? button('read', 'Mark all as read', 'link') : ''}</div>${state.alerts.length ? `<section class="card panel">${state.alerts.map((a) => `<a class="row notice ${a.read ? '' : 'new'}" href="${a.post ? '#post/' + a.post : a.kind === 'request' ? '#friends/received' : profile(users[a.actor])}">${avatar(users[a.actor])}<div class="grow"><strong>${esc(users[a.actor].name)}</strong> ${labels[a.kind]}<small>${stamp(a.created)}</small></div></a>`).join('')}</section>` : empty('bell', 'All caught up', 'Likes, comments and friend requests will appear here.')}`
}
function messagesView() {
  const g = state.groups.find((g) => g._id === key)
  if (g) return groupThread(g)
  const p = users[key]
  if (p && p._id !== me._id)
    return `<section class="card thread"><div class="row"><a href="#messages" aria-label="Back to messages">${icon('arrow-left')}</a>${face(p)}<div class="grow">${nameLink(p)}<small id="typing">${p.online ? 'Online' : ''}</small></div>${p.relation === 'friends' ? circle('voice', 'phone', 'Voice call') + circle('video-call', 'video', 'Video call') : ''}</div>
 <div class="history">${chat.length ? chatBody() : empty('message-circle', 'Start a conversation')}</div>
 ${p.canMessage ? `<form class="flex" data-form="message">${circle('attach', 'paperclip', 'Send photo or video')}${circle('record', 'mic', 'Voice message')}<input type="hidden" name="reply"><input name="text" required maxlength="2000" placeholder="Write a message…" aria-label="Write a message"><button class="icon primary" aria-label="Send">${icon('send', 18)}</button></form>` : '<p>Only friends can message this person.</p>'}</section>`
  return `<div class="heading"><h2>Messages</h2>${circle('new-group', 'users-round', 'New group')}${button('new-chat', icon('square-pen', 17) + 'New message', 'soft')}</div>
 ${state.groups
   .map(
     (g) =>
       `<a class="card panel flex" href="#messages/${g._id}">${icon('users')} ${esc(g.name)} · ${g.members.length}</a>`,
   )
   .join('')}
 ${
   inbox.length
     ? `<div class="card panel">${inbox
         .map(({ last }) => {
           const p = users[last.from === me._id ? last.to : last.from]
           return `<a class="row" href="#messages/${p._id}">${avatar(p)}<div class="grow"><strong>${esc(p.name)}</strong><small class="clip">${last.from === me._id ? 'You: ' : ''}${esc(last.text)}</small></div>${badge(state.unread.find((t) => t._id === p._id)?.count)}<small>${stamp(last.created)}</small></a>`
         })
         .join('')}</div>`
     : empty('mail', 'Your inbox is empty', 'Start a conversation with a friend.')
 }`
}
function settingsView() {
  const pref = (name, label, opts) =>
    `<label class="setting"><span>${label}</span>${select(name, opts, state.privacy[name])}</label>`
  return `<h2>Settings</h2><section class="card panel"><h3>Account</h3>${personRow(me, false, button('edit-profile', 'Edit profile', 'outline'))}<small>${esc(state.email)}</small>
 <div class="setting"><strong>${dark() ? 'Dark' : 'Light'} theme</strong>${theme()}</div></section>
 <form data-form="privacy" class="card panel"><h3>Privacy</h3>
 ${pref('profile', 'Who can see your bio and location?', { everyone: 'Everyone', friends: 'Friends' })}
 ${pref('defaultAudience', 'Default audience for new posts', audiences)}
 ${pref('requests', 'Who can send friend requests?', { everyone: 'Everyone', nobody: 'Nobody' })}
 ${pref('messages', 'Who can send you messages?', { everyone: 'Everyone', friends: 'Friends' })}
 <p class="hint">Everyone means signed-in members. Your name, username and profile photos are visible to members. Existing posts keep their audience.</p>
 <button class="primary">Save settings</button></form>${button('logout', icon('log-out', 18) + 'Sign out', 'outline danger')}`
}
function content() {
  if (page === 'friends') return friendView()
  if (page === 'messages') return messagesView()
  if (page === 'notifications') return notifications()
  if (page === 'settings') return settingsView() + accountPanel()
  let head = ''
  if (page === 'home')
    head =
      storyStrip() +
      composer() +
      `<div class="heading feedTitle"><h3>News feed</h3>${button('stream', icon('list-filter', 17) + (stream === 'following' ? 'Following' : stream === 'all' ? 'Latest' : 'Friends') + icon('chevron-down', 14), 'filter')}</div>`
  if (page === 'profile') head = profileView(users[key]) + profileTabs(users[key])
  if (page === 'reels')
    head = `<div class="heading"><h2>Reels</h2>${button('compose', icon('plus') + 'New reel', 'primary', 'reel')}</div>`
  if (page === 'saved') head = '<h2>Saved posts</h2>'
  if (page === 'post') head = '<h2>Post</h2>'
  if (page === 'explore')
    head = `<h2>Explore</h2><div class="chips">${allTags.map(([tag]) => `<a class="soft" href="#search/${encodeURIComponent('#' + tag)}">#${esc(tag)}</a>`).join('')}</div><h3>People to discover</h3>${peopleList(byRelation('none').slice(0, 6))}<h3>Recent posts</h3>`
  if (page === 'search') {
    const list = people().filter((p) =>
      (p.name + ' @' + p.handle).toLowerCase().includes(key.toLowerCase()),
    )
    head = `<h2>Results for “${esc(key)}”</h2>${list.length ? peopleList(list) : ''}<h3>Posts</h3>`
  }
  return (
    head +
    (feed.length
      ? feed.map(postCard).join('')
      : empty(
          'layers',
          page === 'post'
            ? 'This post is unavailable'
            : page === 'saved'
              ? 'Nothing saved yet'
              : page === 'reels' || (page === 'profile' && profileSection === 'reels')
                ? 'No reels yet'
                : 'No posts yet',
          page === 'home' ? 'Share a moment or find friends in Explore.' : '',
        )) +
    (more ? button('load', 'Load more', 'outline') : '')
  )
}
// Preserve unsent drafts, playback positions and scroll while the feed changes.
function draw(keep = true) {
  const active = document.activeElement
  const current = app.contains(active) ? active.closest('form') : null
  const drafts = [...app.querySelectorAll('form')].map((f) => ({
    kind: f.dataset.form,
    id: f.dataset.id,
    values: new FormData(f),
    focus: current === f ? active.name : null,
    cursor: current === f ? active.selectionStart : null,
  }))
  const playback = keep
    ? [...app.querySelectorAll('.postMedia video')]
        .filter((v) => v.currentTime > 0)
        .map((v) => ({
          src: v.src,
          t: v.currentTime,
          paused: v.paused,
          muted: v.muted,
          volume: v.volume,
        }))
    : []
  const scroller = $('.history'),
    scroll = scroller?.scrollTop,
    bottom = !scroller || scroller.scrollHeight - scroll - scroller.clientHeight < 60
  const stories = $('.stories')?.scrollLeft || 0
  const y = scrollY
  observer.disconnect()
  app.innerHTML = navigation()
  $('#main').innerHTML = content()
  $('#right').innerHTML = sidebar()
  if (page === 'reels') {
    $('#main').classList.add('reelGrid')
    document.querySelectorAll('.postMedia video').forEach((v) => observer.observe(v))
  }
  icons()
  if (keep) {
    for (const video of app.querySelectorAll('.postMedia video')) {
      const data = playback.find((v) => v.src === video.src)
      if (!data) continue
      video.currentTime = data.t
      video.muted = data.muted
      video.volume = data.volume
      if (!data.paused) video.play().catch(() => {})
    }
    for (const d of drafts) {
      const target = [...app.querySelectorAll('form')].find(
        (f) => f.dataset.form === d.kind && f.dataset.id === d.id,
      )
      if (!target) continue
      for (const [k, v] of d.values) target.elements[k].value = v
      const el = d.focus && target.elements[d.focus]
      if (el) {
        el.focus({ preventScroll: true })
        if (d.cursor != null) el.setSelectionRange(d.cursor, d.cursor)
      }
    }
    if ($('.stories')) $('.stories').scrollLeft = stories
    scrollTo(0, y)
  }
  if ($('.history')) $('.history').scrollTop = bottom || !keep ? $('.history').scrollHeight : scroll
}
// Keep the newest response if a socket event overlaps a navigation or local edit.
async function refresh(keep = true, reuseState = false) {
  // Remember clicks made during this fetch even if their writes finish first.
  const inFlight = new Map(mutations)
  activeSnapshot = inFlight
  const beforeMore = more
  const ticket = ++generation
  const params = new URLSearchParams({
    count,
    feed: page === 'reels' ? 'reels' : page === 'saved' ? 'saved' : page === 'home' ? stream : 'all',
  })
  if (page === 'profile') {
    params.set('author', key)
    params.set('section', profileSection)
  }
  if (page === 'post') params.set('post', key)
  if (page === 'search') params.set('search', key)
  const [s, results, m] = await Promise.all([
    reuseState && state ? state : api('state'),
    ['settings', 'friends', 'notifications', 'messages'].includes(page) ? null : api('posts?' + params),
    page === 'messages' ? api(key ? 'messages/' + encodeURIComponent(key) : 'inbox') : null,
  ])
  if (ticket !== generation) return
  if (
    reuseState &&
    results?.posts.some((p) => !users[p.author] || p.comments.some((c) => !users[c.author]))
  )
    return refresh(keep)
  activeSnapshot = null
  const previous = feed
  state = s
  users = Object.fromEntries(s.people.map((p) => [p._id, p]))
  me = users[s.me]
  feed = results?.posts || []
  more = results?.more && count < 200
  for (const change of new Map([...inFlight, ...mutations]).values())
    applyChoice(change, change.desired, false)
  allTags = s.trends
  if (page === 'messages') {
    if (key) {
      chat = m
      if (document.hasFocus() && s.unread.some((v) => v._id === key))
        api('messages/' + key + '/read', {}).catch(fail)
    } else inbox = m
  }
  if (call && users[call.to]?.relation !== 'friends') hangup()
  if (
    reuseState &&
    beforeMore === more &&
    keep &&
    feed.length &&
    previous.length === feed.length &&
    !$('#waiting')
  ) {
    const sameContent = feed.every((post, index) => {
      const before = previous[index]
      return (
        before._id === post._id &&
        before.text === post.text &&
        before.audience === post.audience &&
        before.edited === post.edited &&
        JSON.stringify(before.comments) === JSON.stringify(post.comments)
      )
    })
    if (sameContent) {
      for (const post of feed) renderBar(post)
      return
    }
  }
  draw(keep)
}
function fail(e) {
  toast(e.message || 'Please try again.')
}
function navigate() {
  // Show the new section before waiting for network data.
  const local = ['settings', 'friends', 'notifications'].includes(page)
  const old = feed
  feed = []
  more = false
  if (page === 'reels') feed = old.filter((p) => p.reel)
  if (page === 'profile')
    feed = old.filter((p) => p.author === key && !!p.reel === (profileSection === 'reels'))
  if (page === 'post') feed = old.filter((p) => p._id === key)
  if (page === 'saved') feed = old.filter((p) => state.saved.includes(p._id))
  if (page === 'messages') {
    chat = []
    inbox = []
  }
  draw(false)
  if (!local && !feed.length) {
    const emptyBox = $('#main > .empty') || $('#main .history .empty')
    if (emptyBox) {
      emptyBox.id = 'waiting'
      emptyBox.setAttribute('role', 'status')
      emptyBox.textContent =
        'Loading ' + (page === 'reels' ? 'reels' : page === 'messages' ? 'messages' : 'posts') + '…'
    }
  }
  const route = location.hash
  refresh(true, !local && page !== 'messages').catch((error) => {
    if (route !== location.hash) return
    if ($('#waiting')) $('#waiting').innerHTML = button('retry', 'Try again', 'soft')
    fail(error)
  })
}
function locate() {
  const [name, ...parts] = location.hash.slice(1).split('/')
  page = [...tabs.map((t) => t[0]), 'profile', 'post', 'search'].includes(name) ? name : 'home'
  try {
    key = decodeURIComponent(parts.join('/')).slice(0, 80)
  } catch {
    key = ''
  }
  if (['profile', 'post', 'messages'].includes(page) && !/^[a-zA-Z0-9_-]+$/.test(key)) key = ''
  profileSection = 'posts'
  friendsTab = ['discover', 'received', 'sent'].includes(key) ? key : 'friends'
  count = 10
  opened.clear()
}
async function start() {
  config = await api('config')
  if (location.hash.startsWith('#reset/')) return authScreen('reset')
  locate()
  if (!config.signedIn) {
    if (page === 'post' && key) sessionStorage.sharedPost = '#post/' + key
    authScreen()
    const why = new URLSearchParams(location.search).get('auth')
    if (why)
      toast(
        why === 'existing'
          ? 'This email already has an account. Use your original sign-in method.'
          : 'Google sign-in was cancelled or failed.',
      )
    return
  }
  if (!location.hash && sessionStorage.sharedPost) {
    history.replaceState(null, '', '/' + sessionStorage.sharedPost)
    sessionStorage.removeItem('sharedPost')
    locate()
  }
  await refresh(false)
  socket = io({ transports: ['websocket', 'polling'] })
  socket.on('signal', (m) => incoming(m).catch(fail))
  socket.on('disconnect', () => hangup(false))
  let refreshAccount = false
  socket.on('refresh', (topic) => {
    if (topic === 'reactions' && !feed.length) return
    refreshAccount ||= topic !== 'reactions'
    clearTimeout(timer)
    timer = setTimeout(() => {
      const reuse = !refreshAccount
      refreshAccount = false
      refresh(true, reuse).catch(fail)
    }, 100)
  })
  socket.io.on('reconnect', () => refresh().catch(fail))
  socket.on('disconnect', (why) => {
    if (why === 'io server disconnect') refresh().catch(fail)
  })
  setInterval(() => {
    if (state && state.stories.some((s) => Date.parse(s.expires) <= Date.now())) refresh().catch(fail)
  }, 30000)
}
window.addEventListener('hashchange', () => {
  closeModal()
  if (location.hash.startsWith('#reset/')) return authScreen('reset')
  if (!state) {
    return
  }
  locate()
  scrollTo(0, 0)
  navigate()
})
window.addEventListener('focus', () => {
  if (state && page === 'messages') refresh().catch(fail)
})

let recorder, note
const chatUrl = () => (key.startsWith('g-') ? 'groups/' : 'messages/') + key
async function captureNote() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const parts = []
  try {
    dialog('Voice message', button('stop-note', 'Stop recording', 'primary'))
    const rec = (recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' }))
    rec.ondataavailable = (e) => parts.push(e.data)
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop())
      if (recorder !== rec) return
      recorder = null
      note = new Blob(parts, { type: 'audio/webm' })
      dialog(
        'Voice message',
        `<audio controls></audio>${button('send-note', 'Send recording', 'primary')}`,
      )
      objectURL = URL.createObjectURL(note)
      $('#modal audio').src = objectURL
    }
    rec.start()
    setTimeout(() => {
      if (rec.state === 'recording') rec.stop()
    }, 90000)
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop())
    closeModal()
    throw e
  }
}
async function sendNote() {
  const fd = new FormData()
  fd.append('media', note, 'note.webm')
  fd.append('voice', 'yes')
  await api(chatUrl(), fd)
}
let previewURLs = []
function release() {
  previewURLs.forEach((url) => URL.revokeObjectURL(url))
  previewURLs = []
  if (recorder) {
    recorder.stream.getTracks().forEach((t) => t.stop())
    recorder = null
  }

  if (objectURL) {
    URL.revokeObjectURL(objectURL)
    objectURL = null
  }
}
function closeModal() {
  modal.close()
  modal.innerHTML = ''
  release()
}
modal.addEventListener('cancel', (e) => {
  if (e.target === modal) closeModal()
})
modal.addEventListener('click', (e) => {
  if (e.target.closest('a')) closeModal()
  if (e.target === modal) {
    const r = modal.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      closeModal()
  }
})
function dialog(title, html, cls = '') {
  release()
  modal.className = cls
  modal.innerHTML = `<div class="heading"><h3>${title}</h3>${circle('close', 'x', 'Close')}</div>${html}<div id="feedback" role="status"></div>`
  if (!modal.open) modal.showModal()
  icons(modal)
}
function menu(title, items) {
  dialog(title, `<div class="menu">${items.join('')}</div>`)
}
function confirmAction(title, text, action, k) {
  dialog(
    title,
    `<p>${text}</p><div class="end">${button('close', 'Cancel', 'outline')}${button(action, title, 'primary', k)}</div>`,
  )
}
const pictures = 'image/jpeg,image/png,image/gif,image/webp',
  videos = 'video/mp4,video/webm'
const fileInput = (accept, required = false) =>
  `<input class="file" type="file" name="media" aria-label="Select media" accept="${accept}" ${required ? 'required' : ''}><small>Up to ${config.maxMB} MB</small><div class="preview"></div>`
function compose(mode = '', p) {
  const story = mode === 'story',
    edit = !!p
  const selectFeeling = select(
    'feeling',
    {
      '': 'Add feeling',
      'happy 😊': 'Happy 😊',
      'excited 🎉': 'Excited 🎉',
      'grateful 💚': 'Grateful 💚',
      'inspired 💡': 'Inspired 💡',
      'relaxed 🌿': 'Relaxed 🌿',
    },
    '',
  )
  dialog(
    mode === 'reel' ? 'Share a reel' : story ? 'Add to your story' : edit ? 'Edit post' : 'Create post',
    `<form data-form="${story ? 'story' : edit ? 'edit' : 'post'}" data-id="${p?._id || ''}" class="stack">
 <div class="row">${avatar(me)}<strong class="grow">${esc(me.name)}</strong>${audience(p?.audience)}</div>
 <textarea name="text" rows="4" maxlength="${story ? 140 : 3000}" aria-label="Caption" placeholder="${story ? 'Add a caption…' : 'What’s on your mind?'}">${esc(p?.text)}</textarea>
 ${edit ? media(p.media) : fileInput(mode === 'image' ? pictures : mode === 'video' ? videos : pictures + ',' + videos, story)}
 ${story ? '<p class="hint">Your story disappears after 24 hours.</p>' : edit ? '' : selectFeeling}
 <button class="primary">${story ? 'Share story' : edit ? 'Save changes' : mode === 'reel' ? 'Share reel' : 'Post'}</button></form>`,
  )
  if (!edit && !story) {
    const f = $('#modal .file')
    if (mode === 'reel') {
      f.accept = videos
      f.required = true
      f.insertAdjacentHTML('beforebegin', '<input type="hidden" name="reel" value="yes">')
    } else {
      f.multiple = true
      f.nextElementSibling.textContent =
        'Up to 6 files · ' + config.maxMB + ' MB each · Tag people with @username'
    }
  }
  if (mode === 'image' || mode === 'video' || story || mode === 'reel') $('#modal .file').click()
  else if (mode === 'feeling') $('#modal select[name=feeling]').focus()
  else $('#modal textarea').focus()
}
function showStory(k) {
  const list = state.stories,
    i = list.findIndex((s) => s._id === k),
    s = list[i]
  if (!s) return closeModal()
  const p = users[s.author]
  if (p !== me) api('story/' + k, {}).catch(fail)
  dialog(
    esc(p.name),
    `<progress value="${i + 1}" max="${list.length}"></progress><div class="viewer">${media(s.media)}<p>${esc(s.text)}</p></div><div class="chips">${p === me ? button('viewers', (s.views?.length || 0) + ' views', 'outline', k) + button('pin', s.pin ? 'Remove highlight' : 'Highlight', 'soft', k) : ['❤️', '😂', '👏', '🔥'].map((e) => button('story-heart', e, 'soft', k + '|' + e)).join('')}</div><div class="heading">
 ${circle('story', 'chevron-left', 'Previous story', list[(i + list.length - 1) % list.length]._id)}<small>${i + 1} of ${list.length} · ${stamp(s.created)}</small>${p._id === me._id ? circle('del-story', 'trash-2', 'Delete story', k) : ''}${circle('story', 'chevron-right', 'Next story', list[(i + 1) % list.length]._id)}</div>`,
    'storyDialog',
  )
}
async function run(action, k, el) {
  const p = feed.find((p) => p._id === k)
  const [pid, op] = k.split('|')
  switch (action) {
    case 'forward':
      return menu(
        'Forward text',
        people()
          .filter((p) => p.canMessage)
          .map((p) => button('forward-to', esc(p.name), '', k + '|' + p._id)),
      )
    case 'forward-to':
      await api('messages/' + op, { text: chat.find((m) => m._id === pid).text })
      closeModal()
      return toast('Message forwarded')
    case 'attach':
      return dialog(
        'Send attachment',
        `<form data-form="attachment" class="stack">${fileInput(pictures + ',' + videos, true)}${input('Caption', 'text')}<button class="primary">Send</button></form>`,
      )
    case 'record':
      return captureNote()
    case 'stop-note':
      if (recorder?.state === 'recording') recorder.stop()
      return
    case 'send-note':
      await sendNote()
      break
    case 'answer':
      el.remove()
      return call?.begin()
    case 'hangup':
      return hangup()
    case 'mute': {
      const track = call?.local?.getAudioTracks()[0]
      if (track) {
        track.enabled = !track.enabled
        el.textContent = track.enabled ? 'Mute' : 'Unmute'
      }
      return
    }
    case 'voice':
    case 'video-call':
      return dial(key, action === 'video-call')
    case 'msg-heart':
    case 'msg-remove':
      await api('chat/' + k, { remove: action === 'msg-remove' })
      break
    case 'reply': {
      const m = chat.find((x) => x._id === k),
        input = $('.thread input[name=reply]')
      input.value = m.text.slice(0, 180)
      $('.thread input[name=text]').placeholder = 'Reply to ' + m.text.slice(0, 25)
      $('.thread input[name=text]').focus()
      return
    }
    case 'new-group':
      return dialog(
        'New group',
        `<form data-form="group" class="stack">${input('Group name', 'name', 'text', '', 'required maxlength="60"')}<small>Choose at least two friends</small>${byRelation(
          'friends',
        )
          .map(
            (p) =>
              `<label class="flex"><input type="checkbox" name="members" value="${p._id}">${esc(p.name)}</label>`,
          )
          .join('')}<button class="primary">Create group</button></form>`,
      )
    case 'leave':
      await api('groups/' + k, { leave: true })
      location.hash = 'messages'
      return
    case 'prev':
    case 'next': {
      const a = el.closest('.postMedia').querySelector('.album')
      a.scrollBy({ left: a.clientWidth * (action === 'prev' ? -1 : 1), behavior: 'smooth' })
      return
    }
    case 'fans':
    case 'following':
      return dialog(
        action === 'fans' ? 'Followers' : 'Following',
        users[k][action].map((x) => (users[x] ? personRow(users[x], true) : '')).join('') ||
          'No members yet',
      )
    case 'follow':
      await api('member/' + k, { action: users[k].followed ? 'unfollow' : 'follow' })
      break
    case 'options':
      return menu('Member options', [
        button('report', 'Report member', '', 'member|' + k),
        button('block', 'Block member', 'danger', k),
      ])
    case 'block':
      return confirmAction(
        'Block member',
        'This removes your friendship and prevents direct contact.',
        'confirm-block',
        k,
      )
    case 'confirm-block':
    case 'unblock':
      await api('member/' + k, { action: action === 'unblock' ? 'unblock' : 'block' })
      if (action === 'confirm-block') {
        hangup()
        location.hash = 'settings'
      }
      break
    case 'report':
      return dialog(
        'Report ' + pid,
        `<form data-form="report" data-id="${k}" class="stack"><textarea required minlength="3" maxlength="500" name="reason" placeholder="What happened?"></textarea><button class="primary">Submit report</button></form>`,
      )
    case 'restrict':
      return confirmAction(
        'Suspend member',
        'This will end their sessions and prevent access.',
        'suspend',
        k,
      )
    case 'suspend':
    case 'dismiss':
    case 'hide':
      await api('moderate/' + k, { action })
      break
    case 'verify': {
      const r = await api('verify', {})
      return dialog(
        'Verify email',
        `<form class="stack" data-form="code"><p>Enter the code from ${r.local ? 'the development server terminal' : 'your inbox'}. It expires in 10 minutes.</p>${input('Verification code', 'code', 'text', '', 'required')}<button class="primary">Verify</button></form>`,
      )
    }
    case 'react':
      return menu(
        'Reactions',
        emojis.map((e) =>
          button(
            'set-reaction',
            e + ' ' + p.likes.filter((u) => (p.reactions?.[u] || '❤️') === e).length,
            '',
            k + '|' + e,
          ),
        ),
      )
    case 'set-reaction':
      closeModal()
      return choose(
        feed.find((item) => item._id === pid),
        'like',
        op,
      )
    case 'story-heart':
      await api('story/' + pid, { reaction: op })
      return toast('Reaction sent')
    case 'pin':
      await api('story/' + k, { pin: !state.stories.find((x) => x._id === k).pin })
      break
    case 'viewers': {
      const t = state.stories.find((x) => x._id === k)
      return dialog(
        'Viewers',
        t.views
          ?.map((x) => (users[x] ? personRow(users[x], true, esc(t.feedback?.[x])) : ''))
          .join('') || 'No views yet',
      )
    }

    case 'theme':
      localStorage.groveTheme = document.documentElement.dataset.theme = dark() ? 'light' : 'dark'
      if (state) draw()
      else {
        el.outerHTML = theme()
        icons()
      }
      return
    case 'reveal': {
      const field = $('input[name=password]')
      field.type = field.type === 'password' ? 'text' : 'password'
      el.outerHTML = circle(
        'reveal',
        field.type === 'text' ? 'eye-off' : 'eye',
        field.type === 'text' ? 'Hide password' : 'Show password',
      )
      icons()
      return
    }
    case 'register':
    case 'login':
    case 'forgot':
      if (location.hash.startsWith('#reset/')) history.replaceState(null, '', '/')
      return authScreen(action)
    case 'google':
      if (!config.google) return toast('Set the Google client ID and secret in .env to enable sign-in.')
      location.assign('/api/auth/google')
      return
    case 'demo':
      await api('auth/demo', {})
      location.replace('/')
      return
    case 'logout':
      clearTimeout(timer)
      socket?.disconnect()
      await api('auth/logout', {})
      location.replace('/')
      return
    case 'close':
      return closeModal()
    case 'profile-tab':
      if (profileSection === k) return
      profileSection = k
      count = 10
      opened.clear()
      return navigate()
    case 'create':
      return menu('Create', [
        button('compose', icon('images') + 'Post', '', 'post'),
        button('compose', icon('clapperboard') + 'Reel', '', 'reel'),
      ])
    case 'account':
      return menu('My account', [
        `<a href="${profile(me)}">${avatar(me, 'sm')} View profile</a>`,
        `<a href="#saved">${icon('bookmark')} Saved posts</a>`,
        `<a href="#settings">${icon('settings')} Settings and privacy</a>`,
        button('logout', icon('log-out') + 'Sign out', 'danger'),
      ])
    case 'compose':
      return compose(k)
    case 'story-scroll': {
      const row = $('.stories')
      const end = row.scrollWidth - row.clientWidth
      row.scrollTo({
        left: row.scrollLeft >= end - 3 ? 0 : row.scrollLeft + row.clientWidth * 0.8,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
      return
    }
    case 'new-story':
      return compose('story')
    case 'story':
      return showStory(k)
    case 'del-story':
      return confirmAction('Delete story', 'Remove this story now?', 'confirm-story', k)
    case 'confirm-story':
      await api('stories/' + k, undefined, 'DELETE')
      break
    case 'zoom':
      return dialog('Photo', media({ kind: 'image', url: el.getAttribute('src') }), 'zoom')
    case 'edit-profile':
      return dialog(
        'Edit profile',
        `<form data-form="profile" class="stack">${input('Full name', 'name', 'text', me.name, 'required minlength="2" maxlength="60"')}${input('Username', 'handle', 'text', me.handle, 'required minlength="3" maxlength="24" pattern="[A-Za-z0-9_]{3,24}" autocomplete="off" aria-describedby="handleHint"')}<small role="status" id="handleHint">3–24 letters, numbers or underscores</small><label>Bio<textarea rows="4" name="bio" maxlength="220">${esc(me.bio)}</textarea></label>${input('Location', 'location', 'text', me.location, 'maxlength="70"')}<button class="primary">Save profile</button></form>`,
      )
    case 'picture':
      return dialog(
        'Change ' + (k === 'cover' ? 'cover' : 'profile photo'),
        `<form data-form="picture" class="stack"><input type="hidden" name="part" value="${k}">${fileInput(pictures, true)}<button class="primary">Upload photo</button></form>`,
      )
    case 'friends-tab':
      location.hash = 'friends/' + k
      return
    case 'friend':
      if (op === 'remove')
        return confirmAction(
          'Unfriend',
          'Remove ' + esc(users[pid].name) + ' from your friends?',
          'confirm-unfriend',
          k,
        )
    // The confirmation button supplies the same person ID and action.
    case 'confirm-unfriend':
      await api('links/' + pid, { action: op })
      closeModal()
      await refresh()
      return toast(
        {
          remove: 'Friend removed',
          cancel: 'Request cancelled',
          accept: 'Request accepted',
          decline: 'Request declined',
          request: 'Friend request sent',
        }[op],
      )
    case 'read':
      await api('notifications/read', {})
      break
    case 'new-chat': {
      const candidates = people().filter((p) => p.canMessage)
      return dialog(
        'New message',
        candidates
          .map((p) => `<a class="row" href="#messages/${p._id}">${avatar(p)}${esc(p.name)}</a>`)
          .join('') || '<p>Add a friend to start messaging.</p>',
      )
    }
    case 'stream':
      return menu('News feed', [
        button('set-stream', 'Following', '', 'following'),
        button('set-stream', icon('clock') + 'Latest posts', '', 'all'),
        button('set-stream', icon('users') + 'Friends and me', '', 'friends'),
      ])
    case 'set-stream':
      stream = k
      count = 10
      closeModal()
      return navigate()
    case 'load':
      count += 10
      return refresh(true, true)
    case 'comments':
      if (opened.has(k) && page !== 'post') opened.delete(k)
      else opened.add(k)
      const article = document.getElementById('post-' + k)
      if (!article || !p) return
      article.querySelector('.comments')?.remove()
      if (opened.has(k) || page === 'post') {
        const template = document.createElement('template')
        template.innerHTML = postCard(p)
        const comments = template.content.querySelector('.comments')
        icons(comments)
        article.append(comments)
        comments.querySelector('input').focus()
      }
      return
    case 'retry':
      return navigate()
    case 'like':
      return choose(p, 'like')
    case 'save':
      closeModal()
      return choose(p, 'save')
    case 'share': {
      const url = location.origin + '/#post/' + k
      try {
        await navigator.clipboard.writeText(url)
        closeModal()
        toast('Link copied. The post’s audience still applies.')
      } catch {
        dialog('Share link', input('Copy this link', 'link', 'text', url, 'readonly'))
        $('#modal input').select()
      }
      return
    }
    case 'post-options':
      return menu('Post options', [
        button('report', 'Report post', 'danger', 'post|' + k),
        button('share', icon('link') + 'Copy link', '', k),
        button(
          'save',
          icon('bookmark') + (state.saved.includes(k) ? 'Remove from saved' : 'Save post'),
          '',
          k,
        ),
        ...(p.author === me._id
          ? [
              button('edit', icon('pencil') + 'Edit post', '', k),
              button('delete', icon('trash-2') + 'Delete post', 'danger', k),
            ]
          : []),
      ])
    case 'edit':
      return compose('', p)
    case 'delete':
      return confirmAction(
        'Delete post',
        'This also deletes its comments and media.',
        'confirm-delete',
        k,
      )
    case 'confirm-delete':
      await api('posts/' + k, undefined, 'DELETE')
      break
    case 'del-comment':
      return confirmAction('Delete comment', 'Remove this comment?', 'confirm-comment', k)
    case 'confirm-comment':
      await api('posts/' + pid + '/remove-comment', { comment: op })
      break
    default:
      return
  }
  closeModal()
  await refresh()
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-do]')
  if (!el || el.dataset.busy) return
  el.dataset.busy = 'true'
  try {
    await run(el.dataset.do, el.dataset.key || '', el)
  } catch (err) {
    fail(err)
  } finally {
    delete el.dataset.busy
  }
})
document.addEventListener(
  'scroll',
  (e) => {
    if (e.target.classList?.contains('stories')) {
      const row = e.target
      row.parentElement.classList.toggle(
        'atEnd',
        row.scrollLeft >= row.scrollWidth - row.clientWidth - 3,
      )
    }
  },
  true,
)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('img[data-do]')) e.target.click()
})
document.addEventListener('change', (e) => {
  if (!e.target.matches('.file')) return
  const files = [...e.target.files]
  release()
  $('.preview').innerHTML = ''
  if (files.length > 6 || files.some((f) => f.size > config.maxMB * 1024 * 1024)) {
    e.target.value = ''
    return toast('Choose up to 6 files, each within ' + config.maxMB + ' MB.')
  }
  $('.preview').innerHTML = files
    .map((f) => {
      const url = URL.createObjectURL(f)
      previewURLs.push(url)
      return media({ url, kind: f.type.startsWith('video') ? 'video' : 'image' })
    })
    .join('')
})
let checkTimer
document.addEventListener('input', (e) => {
  const field = e.target
  if (!field.matches('[data-form="profile"] input[name=handle]')) return
  clearTimeout(checkTimer)
  const handle = field.value.toLowerCase()
  const hint = $('#handleHint')
  field.setCustomValidity('')
  hint.className = ''
  if (!/^[a-z0-9_]{3,24}$/.test(handle)) {
    hint.textContent = 'Use 3–24 letters, numbers or underscores.'
    return
  }
  if (handle === me.handle) {
    hint.textContent = 'Current username'
    return
  }
  hint.textContent = 'Checking availability…'
  checkTimer = setTimeout(async () => {
    try {
      const result = await api('username/' + handle)
      if (!field.isConnected || field.value.toLowerCase() !== handle) return
      hint.textContent = result.available
        ? 'Username available'
        : 'Username already exists. Choose another.'
      hint.className = result.available ? 'link' : 'danger'
      field.setCustomValidity(result.available ? '' : hint.textContent)
    } catch {
      if (field.value.toLowerCase() === handle)
        hint.textContent = 'Availability will be checked when you save.'
    }
  }, 250)
})
document.addEventListener('submit', async (e) => {
  e.preventDefault()
  const form = e.target,
    fd = new FormData(form),
    v = Object.fromEntries(fd),
    kind = form.dataset.form
  const submit = form.querySelector('button:not([type=button])')
  if (submit?.disabled) return
  const label = submit?.innerHTML
  if (submit) {
    submit.disabled = true
    if (['post', 'story', 'picture', 'attachment'].includes(kind))
      submit.textContent = fd.get('media')?.size ? 'Uploading…' : 'Publishing…'
    if (kind === 'comment' || kind === 'message') submit.textContent = '…'
  }
  try {
    switch (kind) {
      case 'attachment':
        await api(chatUrl(), fd)
        break
      case 'report': {
        const [kind, target] = form.dataset.id.split('|')
        await api('report', { kind, target, reason: v.reason })
        closeModal()
        return toast('Report submitted')
      }
      case 'code':
        await api('verify', v)
        break
      case 'group': {
        const g = await api('groups', { name: v.name, members: fd.getAll('members') })
        closeModal()
        location.hash = 'messages/' + g._id
        return
      }
      case 'login':
      case 'register':
        await api('auth/' + kind, v)
        location.replace('/')
        return
      case 'forgot': {
        const result = await api('auth/forgot', v)
        dialog(
          'Check your email',
          `<p>If your address has a password account, a reset link has been requested.${result.local ? ' In development, look in the server terminal for the link.' : ''}</p>${button('close', 'Done', 'primary')}`,
        )
        authScreen()
        return
      }
      case 'reset':
        await api('auth/reset', { ...v, token: location.hash.split('/')[1] })
        history.replaceState(null, '', '/')
        authScreen()
        return toast('Password changed. Sign in to continue.')
      case 'search':
        location.hash = v.q.trim() ? 'search/' + encodeURIComponent(v.q.trim()) : 'explore'
        return
      case 'post':
      case 'story':
        const published = await api(kind === 'post' ? 'posts' : 'stories', fd)
        if (!form.isConnected) {
          refresh().catch(fail)
          return toast('Published')
        }
        closeModal()
        const onHome = page === 'home' && stream === 'all'
        stream = 'all'
        if (published.post && onHome) {
          feed = [published.post, ...feed.filter((x) => x._id !== published.post._id)]
          draw()
          scrollTo(0, 0)
          // Fetch updated sidebar data without rebuilding the newly published post.
          const version = ++generation
          api('state')
            .then((result) => {
              if (generation !== version || !state) return
              state.trends = allTags = result.trends
              $('#right').innerHTML = sidebar()
              icons($('#right'))
            })
            .catch(fail)
          return toast('Post published')
        }
        if (page !== 'home') location.hash = 'home'
        else {
          scrollTo(0, 0)
          await refresh()
        }
        return toast(kind === 'story' ? 'Story shared' : 'Post published')
      case 'edit':
        await api('posts/' + form.dataset.id, v, 'PATCH')
        break
      case 'privacy':
        await api('privacy', v, 'PATCH')
        break
      case 'picture':
      case 'profile':
        await api('profile', kind === 'picture' ? fd : v, 'PATCH')
        break
      case 'comment':
        await api('posts/' + form.dataset.id + '/comment', v)
        form.reset()
        await refresh(true, true)
        return
      case 'message':
        await api((key.startsWith('g-') ? 'groups/' : 'messages/') + key, v)
        if (form.elements.reply) form.elements.reply.value = ''
        form.reset()
        await refresh()
        if ($('.history')) $('.history').scrollTop = $('.history').scrollHeight
        return
    }
    closeModal()
    await refresh(false)
    toast('Changes saved')
  } catch (err) {
    fail(err)
  } finally {
    if (submit) {
      submit.disabled = false
      submit.innerHTML = label
    }
  }
})

const emojis = ['❤️', '👍', '😂', '😮', '😢', '😡']
function gallery(p) {
  if (!p.gallery?.length || p.gallery.length === 1) return media(p.media, true)
  return `<div class="album">${p.gallery.map((m) => `<div>${media(m, true)}</div>`).join('')}</div><div class="heading">${circle('prev', 'chevron-left', 'Previous attachment')}<small>${p.gallery.length} attachments</small>${circle('next', 'chevron-right', 'Next attachment')}</div>`
}
function identityExtra(p) {
  return `<div class="chips stats">${button('fans', p.fans.length + ' followers', '', p._id)}${button('following', p.following.length + ' following', '', p._id)}
 ${p === me ? '' : button('follow', p.followed ? 'Following' : '+ Follow', 'soft', p._id) + circle('options', 'ellipsis', 'Member options', p._id)}</div>
 <div class="chips">${state.stories
   .filter((t) => t.pin && t.author === p._id)
   .map((t) =>
     button('story', icon('star', 15) + esc(t.text.slice(0, 20) || 'Highlight'), 'soft', t._id),
   )
   .join('')}</div>`
}
function accountPanel() {
  return `<div class="card panel stack"><h3>Account & safety</h3>${state.verified ? 'Email verified ✓' : button('verify', 'Verify email', 'soft')}
 <small>User ID · ${me._id}</small>
 ${state.blocked.map((p) => button('unblock', 'Unblock ' + esc(p.name), 'outline', p._id)).join('')}
 ${state.admin ? `<h3>Admin dashboard</h3><p>${state.people.length} visible members · ${state.reports.length} open reports</p>${state.reports.map((r) => `<section><a class="link" href="#${r.kind === 'post' ? 'post' : 'profile'}/${r.target}">Review ${r.kind}</a><p>${esc(r.summary)}</p><strong>${esc(r.reason)}</strong><div class="chips">${button('dismiss', 'Dismiss', 'outline', r._id)}${r.kind === 'post' ? button('hide', 'Hide post', 'outline danger', r._id) : button('restrict', 'Suspend member', 'outline danger', r._id)}</div></section>`).join('')}` : ''}</div>`
}
function chatBody() {
  return chat
    .map(
      (c) =>
        `<div class="bubble ${c.from === me._id ? 'mine' : ''}">${c.group ? '<strong>' + esc(users[c.from]?.name) + '</strong><br>' : ''}${c.reply ? `<blockquote>${esc(c.reply)}</blockquote>` : ''}${esc(c.text)}${c.attachment?.kind === 'audio' ? `<audio controls src="${c.attachment.url}"></audio>` : media(c.attachment, true)}<small>${stamp(c.created)}${c.from === me._id && c.read ? ' · Read' : ''} ${button('msg-heart', '♡ ' + (c.hearts?.length || ''), 'tiny', c._id)}${!c.attachment ? button('forward', 'Forward', 'tiny', c._id) : ''}${!c.group ? button('reply', 'Reply', 'tiny', c._id) : ''}${c.from === me._id ? button('msg-remove', 'Delete', 'tiny', c._id) : ''}</small></div>`,
    )
    .join('')
}
function groupThread(g) {
  return `<section class="card thread"><div class="row"><a href="#messages">${icon('arrow-left')}</a><strong class="grow">${esc(g.name)} · ${g.members.length}</strong>${button('leave', 'Leave', 'danger', g._id)}</div><div class="history">${chatBody()}</div><form class="flex" data-form="message">${circle('attach', 'paperclip', 'Send photo or video')}${circle('record', 'mic', 'Voice message')}<input name="text" maxlength="2000" required placeholder="Message the group"><button class="primary icon" aria-label="Send">${icon('send')}</button></form></section>`
}
let typingTimer,
  typingSent = 0,
  call
function signal(to, type, data) {
  socket.emit('signal', { to, type, data })
}
document.addEventListener('input', (e) => {
  if (e.target.closest('[data-form=message]') && users[key] && Date.now() - typingSent > 1200) {
    typingSent = Date.now()
    signal(key, 'typing')
  }
})
function hangup(send = true) {
  if (!call) return
  const c = call
  call = null
  if (send) signal(c.to, 'end')
  c.pc.close()
  c.local?.getTracks().forEach((t) => t.stop())
  c.box.remove()
}
async function dial(to, video, offer) {
  if (call) return toast('Finish the current call first.')
  const pc = new RTCPeerConnection({ iceServers: state.ice })
  const box = document.createElement('section')
  box.className = 'callBox card stack'
  box.innerHTML = `<strong>${esc(users[to].name)}</strong><small>${offer ? 'Incoming ' + (video ? 'video' : 'voice') + ' call' : 'Calling…'}</small><video autoplay playsinline></video><video autoplay muted playsinline class="local"></video><div class="flex">${offer ? button('answer', 'Answer', 'primary') : ''}${button('mute', 'Mute', 'outline')}${button('hangup', 'End', 'danger outline')}</div>`
  document.body.append(box)
  const c = (call = { to, pc, box, queue: [] })
  pc.onicecandidate = (e) => {
    if (e.candidate) signal(to, 'ice', e.candidate)
  }
  pc.ontrack = (e) => {
    box.querySelector('video').srcObject = e.streams[0]
  }
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') box.querySelector('small').textContent = 'Connected'
    if (pc.connectionState === 'failed' && call === c) {
      hangup()
      toast('Call failed. Check ICE server settings.')
    }
  }
  c.begin = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video })
      if (call !== c) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      c.local = stream
      box.querySelector('.local').srcObject = stream
      stream.getTracks().forEach((t) => pc.addTrack(t, stream))
      if (offer) await remote(c, offer)
      await pc.setLocalDescription(offer ? await pc.createAnswer() : await pc.createOffer())
      signal(to, offer ? 'answer' : 'offer', { video, sdp: pc.localDescription })
    } catch (e) {
      if (call === c) hangup()
      fail(e)
    }
  }
  if (!offer) await c.begin()
  setTimeout(() => {
    if (call === c && pc.connectionState !== 'connected') hangup()
  }, 60000)
}
async function remote(c, sdp) {
  await c.pc.setRemoteDescription(sdp)
  for (const candidate of c.queue) await c.pc.addIceCandidate(candidate)
  c.queue = []
}
async function incoming({ type, from, data }) {
  if (type === 'end' && call?.to === from) return hangup(false)
  if (users[from]?.relation !== 'friends') return
  if (type === 'typing' && key === from && $('#typing')) {
    $('#typing').textContent = 'Typing…'
    clearTimeout(typingTimer)
    typingTimer = setTimeout(() => {
      if ($('#typing')) $('#typing').textContent = ''
    }, 2500)
  }
  if (type === 'offer') {
    if (call) return signal(from, 'end')
    return dial(from, !!data.video, data.sdp)
  }
  if (call?.to !== from) return
  if (type === 'ice') {
    if (call.pc.remoteDescription) await call.pc.addIceCandidate(data)
    else call.queue.push(data)
  }
  if (type === 'answer') await remote(call, data.sdp)
}
const observer = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const v = e.target
      if (e.intersectionRatio > 0.6) {
        v.muted = true
        v.loop = true
        v.play().catch(() => {})
      } else v.pause()
    }
  },
  { threshold: [0, 0.6] },
)

start().catch(fail)