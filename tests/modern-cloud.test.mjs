import test from 'node:test';
import assert from 'node:assert/strict';
import {CLOUD_FIELD, createCloud} from '../modern/cloud.js';

const first = {id:'first'};
const second = {id:'second'};
const bundle = plans => ({version:1, plans, progress:{}});
const empty = () => bundle({});
const mergeData = (local = empty(), remote = empty()) => bundle({...remote.plans, ...local.plans});
const stamp = '2026-12-01T00:00:00.000Z';

function fakeCloud({cached = first, account = first, initial = {}, beforeUpdate, beforeInsert} = {}) {
  const rows = new Map(Object.entries(initial));
  let observer;
  const stats = {reads:0, updates:0, inserts:0};
  const client = {
    auth:{
      getSession:async () => ({data:{session:cached && {user:cached}}}),
      getUser:async () => ({data:{user:account}}),
      onAuthStateChange:callback => { observer = callback; },
      signInWithPassword:async () => ({data:{session:{user:account}}}),
      signOut:async () => (observer('SIGNED_OUT', null), {error:null}),
    },
    from(table) {
      assert.equal(table, 'words_progress');
      const filters = new Map();
      let update;
      const query = {
        eq(key, value) { filters.set(key, value); return query; },
        select() {
          if (!update) return query;
          return (async () => {
            stats.updates++;
            const id = filters.get('user_id');
            await beforeUpdate?.({id, rows, stats, observer});
            const row = rows.get(id);
            if (row?.updated_at !== filters.get('updated_at')) return {data:[]};
            rows.set(id, structuredClone(update));
            return {data:[{user_id:id}]};
          })();
        },
        async maybeSingle() {
          stats.reads++;
          return {data:structuredClone(rows.get(filters.get('user_id')) ?? null)};
        },
        update(payload) { update = payload; return query; },
        async insert(row) {
          stats.inserts++;
          await beforeInsert?.({rows, row});
          if (rows.has(row.user_id)) return {error:{code:'23505', message:'duplicate key'}};
          rows.set(row.user_id, structuredClone(row));
          return {data:null};
        },
      };
      return query;
    },
  };
  return {client, rows, stats, emit:(event, session) => observer(event, session)};
}

function adapter(fake, local = new Map()) {
  const statuses = [];
  const cloud = createCloud({
    loadClient:() => fake.client, getData:id => local.get(id) ?? empty(),
    applyData:(id, value) => local.set(id, value),
    mergeData, onStatus:status => statuses.push(status),
  });
  return {cloud, statuses, local};
}

test('merges plans and retries if another device updates legacy data first', async () => {
  const fake = fakeCloud({
    initial:{first:{updated_at:stamp, data:{oldProgress:{kept:true}, [CLOUD_FIELD]:bundle({remote:{id:'remote'}})}}},
    beforeUpdate({rows, stats}) {
      if (stats.updates !== 1) return;
      rows.set('first', {updated_at:'2026-12-01T00:00:00.001Z', data:{
        oldProgress:{kept:true, changed:true},
        [CLOUD_FIELD]:bundle({remote:{id:'remote'}, otherDevice:{id:'otherDevice'}}),
      }});
    },
  });
  const {cloud, statuses, local} = adapter(fake, new Map([['first', bundle({home:{id:'home'}})]]));
  await cloud.restore();
  assert.equal(fake.stats.updates, 2);
  const saved = fake.rows.get('first').data;
  assert.deepEqual(saved.oldProgress, {kept:true, changed:true});
  assert.deepEqual(Object.keys(saved[CLOUD_FIELD].plans).sort(), ['home','otherDevice','remote']);
  assert.deepEqual(saved[CLOUD_FIELD], local.get('first'));
  assert.equal(typeof statuses.at(-1).lastSync, 'number');
  await cloud.sync();
  assert.equal(fake.stats.updates, 2);
});

test('concurrent creation merges the other writer instead of overwriting the row', async () => {
  const fake = fakeCloud({beforeInsert({rows}) {
    rows.set('first', {updated_at:stamp, data:{archive:true, [CLOUD_FIELD]:bundle({other:{id:'other'}})}});
  }});
  const {cloud} = adapter(fake, new Map([['first', bundle({mine:{id:'mine'}})]]));
  await cloud.restore();
  assert.equal(fake.stats.inserts, 1);
  assert.equal(fake.stats.updates, 1);
  assert.deepEqual(fake.rows.get('first').data, {archive:true, [CLOUD_FIELD]:bundle({other:{id:'other'}, mine:{id:'mine'}})});
});

test('guest and stale cached sessions never touch the progress table', async () => {
  for (const fake of [fakeCloud({cached:null}), fakeCloud({account:null}), fakeCloud({account:second})]) {
    const {cloud, statuses} = adapter(fake);
    await cloud.restore();
    assert.deepEqual(fake.stats, {reads:0, updates:0, inserts:0});
    if (cloud.owner()) assert.match(statuses.at(-1).error, /登录已失效/);
  }
});

test('a tab changing accounts during a compare-and-swap leaves new account status alone', async () => {  let resume;
  const waiting = new Promise(resolve => { resume = resolve; });
  let started;
  const entered = new Promise(resolve => { started = resolve; });
  const fake = fakeCloud({
    initial:{first:{updated_at:stamp,data:{archive:true}}},
    async beforeUpdate(){ started(); await waiting; },
  });
  const {cloud, statuses} = adapter(fake, new Map([['first', bundle({one:{id:'one'}})]]));
  const restoring = cloud.restore();
  await entered;
  fake.emit('SIGNED_IN', {user:second});
  resume();
  await restoring;
  assert.equal(cloud.owner(), null);
  assert.equal(statuses.at(-1).busy, false);
  assert.equal(statuses.at(-1).lastSync, null);
  assert.equal(statuses.at(-1).error, '');
  assert.equal(fake.rows.has('second'), false);
});

test('reset replaces the account copy instead of merging old progress', async () => {
  const fake = fakeCloud({
    initial:{first:{updated_at:stamp, data:{archive:true, [CLOUD_FIELD]:bundle({remote:{id:'remote'}})}}},
  });
  const {cloud, local} = adapter(fake, new Map([['first', bundle({home:{id:'home'}})]]));
  await cloud.restore();
  assert.deepEqual(Object.keys(local.get('first').plans).sort(), ['home', 'remote']);
  const cleared = bundle({home:{id:'home'}});
  assert.equal(await cloud.reset(cleared), true);
  assert.deepEqual(fake.rows.get('first').data, {archive:true, [CLOUD_FIELD]:cleared});
});

test('guest reset never touches the progress table', async () => {
  const fake = fakeCloud({cached:null});
  const {cloud} = adapter(fake);
  await cloud.restore();
  assert.equal(await cloud.reset(bundle({})), false);
  assert.deepEqual(fake.stats, {reads:0, updates:0, inserts:0});
});
