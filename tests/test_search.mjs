import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Use the shared script exactly as the file gallery and iPhone picker do.
const source = readFileSync(new URL('../reaction-search.js', import.meta.url), 'utf8');
const storage = new Map();
const { createSearch } = new Function('localStorage', source + '\nreturn ReactionSearch;')({
  getItem: key => storage.get(key),
  setItem: (key, value) => storage.set(key, value),
});

const rows = [
  {id:'first', title:'Café!', category:'Replies', tags:['tears', 'sheet one', 'examples'], collection:'goobers'},
  {id:'second', title:'Shook', category:'Reply', tags:['teary', 'sheet two'], alsoIn:['goobers']},
  {id:'third', title:'OK', category:'Love', tags:['heart', 'crying'], collection:'goobers', animation:{}},
  {id:'pack', title:'Cat', category:'Love', tags:['cry'], collection:'custom', collectionName:'New Pack', previewOnly:true},
];
const options = {storageKey:'profile'};
const a = createSearch(rows, options), b = createSearch(rows, options);
const ids = (query, filters = {}) => a.find({collection:'all', query, ...filters}).rows.map(row => row.id);

assert.deepEqual(a.categories, ['Examples', 'Love', 'Replies']);
assert.deepEqual(ids(''), ['first', 'second', 'third']);
assert.deepEqual(ids('', {collection:'goobers'}), ['first', 'third', 'second']);
assert.deepEqual(ids('goofy goobers'), ['first', 'second', 'third']);
assert.deepEqual(ids('new pack'), []);
assert.deepEqual(ids('new pack', {ids:new Set(['pack'])}), ['pack']);
assert.deepEqual(ids('ok'), ['third']);
assert.deepEqual(ids('cafe'), ['first']);
assert.deepEqual(ids('tears', {category:'Reply'}), ['first', 'second']);
assert.deepEqual(a.similar('first').map(row => row.id), ['second']);
assert.deepEqual(ids('cry', {motion:'animated', tags:['hearts']}), ['third']);
assert.deepEqual(ids('sheet 1 tears'), ['first']);
const filtered = a.find({collection:'all', category:'Love'});
assert.equal(filtered.total, 3);
assert.deepEqual([...filtered.counts], [['Examples', 1], ['Love', 1], ['Replies', 2]]);

// A usage change reranks ties, but exact titles beat nicknames and exact tags.
b.use('second');
assert.equal(a.refreshPreferences(), true);
assert.equal(a.refreshPreferences(), false);
assert.deepEqual(ids('tears'), ['second', 'first']);
assert.ok(b.addAlias('second', 'Cafe').ok);
assert.ok(b.addAlias('second', 'Sheet One').ok);
a.refreshPreferences();
assert.deepEqual(ids('café'), ['first', 'second']);
assert.deepEqual(ids('sheet one'), ['second', 'first']);
assert.deepEqual(ids('sheet one', {tags:['sheet one']}), ['first']);
assert.ok(b.removeAlias('second', 'café').ok);
a.refreshPreferences();
assert.deepEqual(ids('cafe'), ['first']);
// An alias can change without changing the length of the alias list. Another
// collection in the same profile can also have rows absent from this gallery.
storage.set('profile', JSON.stringify({second:{aliases:['new name']}, missing:{uses:1}}));
a.refreshPreferences();
assert.deepEqual(ids('new name'), ['second']);
assert.deepEqual(ids('sheet one'), ['first']);
storage.clear();
a.refreshPreferences();
assert.deepEqual(ids('new name'), []);
assert.deepEqual(ids('tears'), ['first', 'second']);
assert.deepEqual(createSearch([]).find().rows, []);
console.log('Shared search, ranking, filters and cross-tab preferences passed');
