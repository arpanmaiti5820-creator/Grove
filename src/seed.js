import { users, member, links, pair, notices, posts, messages, stories, id } from './config.js'
const ago = (m) => new Date(Date.now() - 60000 * m)
const image = (name) => '/assets/' + name + '.jpg'
const photo = (name) => ({ url: image(name), kind: 'image' })
const people = [
  [
    'alex',
    'Alex Morgan',
    'Weekend photographer. Always looking for a quieter trail.',
    'Portland, OR',
    'hike',
  ],
  ['maya', 'Maya Chen', 'Outdoors, on film.', 'Seattle, WA', 'lake'],
  ['noah', 'Noah Ellis', 'Designer and coffee enthusiast.', 'Brooklyn, NY', 'desk'],
  ['leah', 'Leah Park', 'Architect and urban explorer.', 'Chicago, IL', 'city'],
  ['dan', 'Daniel Reed', 'Long walks and slow mornings.', 'Vancouver, BC', 'road'],
  ['zoe', 'Zoe Brooks', 'On the coast.', 'San Diego, CA', 'shore'],
  ['sam', 'Sam Rivera', 'Freelance photographer.', 'Portland, OR', 'dawn'],
  ['sara', 'Sofia Silva', 'Illustrator. Book collector.', 'Austin, TX', 'morning'],
  ['lucas', 'Lucas Mills', 'Cycling, hiking and everything outdoors.', 'Denver, CO', 'forest'],
]
export async function seed() {
  if (!(await users.findOne({ _id: 'alex' }))) {
    await users.insertMany(
      people.map(([key, name, bio, location, cover]) => ({
        ...member(name, name.toLowerCase().replace(' ', ''), key + '@demo.invalid'),
        _id: key,
        bio,
        location,
        avatar: image(key),
        cover: image(cover),
      })),
    )
    const edge = (a, b, status = 'friends') => ({ _id: pair(a, b), from: a, members: [a, b], status })
    await links.insertMany(
      ['maya', 'noah', 'leah', 'dan', 'zoe']
        .map((k) => edge('alex', k))
        .concat([
          edge('sam', 'maya'),
          edge('sam', 'dan'),
          edge('sam', 'leah'),
          edge('sara', 'leah'),
          edge('sara', 'zoe'),
          edge('lucas', 'dan'),
          edge('lucas', 'alex', 'pending'),
        ]),
    )
    const post = (author, text, pic, age, likes = []) => ({
      _id: id(),
      author,
      text,
      media: photo(pic),
      audience: 'public',
      created: ago(age),
      likes,
      comments: [],
    })
    const first = post(
      'maya',
      'Early mornings in the Dolomites. Had the whole lake to ourselves for a few quiet minutes. 🌲  #Travel #Photography',
      'lake',
      18,
      ['sam', 'leah', 'dan', 'sara', 'lucas', 'noah', 'zoe'],
    )
    first.comments.push(
      { _id: id(), author: 'dan', text: 'That reflection! Worth the early start.', created: ago(13) },
      { _id: id(), author: 'zoe', text: 'Adding this to my list.', created: ago(6) },
    )
    const second = post(
      'noah',
      'Finally found a studio with room for everyone. The light in here is unreal. #Design #Architecture',
      'desk',
      55,
      ['alex', 'leah', 'sam'],
    )
    const mine = post(
      'alex',
      'Taking the scenic route this weekend. #Outdoors #Photography #Travel',
      'dawn',
      170,
      ['maya', 'zoe', 'sam'],
    )
    await posts.insertMany([
      first,
      second,
      mine,
      post('zoe', 'A long walk with no destination. #Travel #Outdoors', 'shore', 380, ['maya', 'dan']),
      post('leah', 'Looking up on my walk home. #Architecture #Photography #Design', 'city', 510, [
        'dan',
      ]),
      post('dan', 'One more for the hiking list. #Outdoors #Travel', 'hike', 850, [
        'alex',
        'maya',
        'leah',
      ]),
      post('sam', 'Coffee with the crew before our photo walk. #Photography', 'morning', 1200, [
        'sara',
        'maya',
      ]),
    ])
    await users.updateOne({ _id: 'alex' }, { $set: { saved: [second._id] } })
    await notices.insertMany(
      [
        ['maya', 'like', mine._id, 28],
        ['lucas', 'request', '', 63],
        ['zoe', 'like', mine._id, 78],
      ].map(([actor, kind, post, m]) => ({
        _id: id(),
        actor,
        kind,
        post,
        created: ago(m),
        to: 'alex',
        read: m > 65,
      })),
    )
    await messages.insertMany(
      [
        ['maya', 'alex', 'Are we still on for the photo walk?', 130],
        ['alex', 'maya', 'Absolutely! Let’s meet by the river.', 105],
        ['maya', 'alex', 'Perfect, see you Saturday!', 4],
        ['noah', 'alex', 'Come by the studio sometime!', 62],
      ].map(([from, to, text, m]) => ({
        _id: id(),
        from,
        to,
        thread: pair(from, to),
        text,
        created: ago(m),
        read: m > 10,
      })),
    )
  }
  if (!(await stories.findOne({ expires: { $gt: new Date() } }))) {
    await stories.insertMany(
      [
        ['dan', 'road', 'Into the woods'],
        ['maya', 'morning', 'Coffee first'],
        ['zoe', 'shore', 'A little sunshine'],
        ['leah', 'city', 'After the rain'],
        ['noah', 'hike', 'Weekend escape'],
      ].map(([author, pic, text], i) => ({
        _id: id(),
        author,
        media: photo(pic),
        audience: 'public',
        text,
        created: ago(12 + i * 21),
        expires: ago(-1400 + i * 21),
      })),
    )
  }
}
