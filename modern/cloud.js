const SUPABASE = {url:'https://pxzirgzyryohqqinrgxu.supabase.co',anonKey:'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB4emlyZ3p5cnlvaHFxaW5yZ3h1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTEyNTQ4MzUsImV4cCI6MjEwNjgzMDgzNX0.BMTh2RNH4eni3j4ktKaS44aE0MgpbxV8-3EwQPjv1-8',table:'words_progress',cdn:'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js'};

export const CLOUD_FIELD = 'globalStudyV1';
const RETRIES = 4;
const SYNC_DELAY = 1800;

let defaultClient;
function loadSupabase() {
  if (!defaultClient) {
    defaultClient = new Promise((resolve, reject) => {
      function connect() {
        try {
          resolve(window.supabase.createClient(SUPABASE.url, SUPABASE.anonKey));
        } catch (error) {
          reject(error);
        }
      }
      if (window.supabase?.createClient) {
        connect();
        return;
      }
      const script = document.createElement('script');
      script.src = SUPABASE.cdn;
      script.onload = connect;
      script.onerror = () => {
        script.remove();
        reject(new Error('无法加载 Supabase，请检查网络'));
      };
      document.head.append(script);
    }).catch(error => {
      defaultClient = null;
      throw error;
    });
  }
  return defaultClient;
}

function resultData({data, error}) {
  if (error) throw error;
  return data;
}

function sameJson(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

/**
 * Exchange only the modern study namespace in the existing words_progress row.
 * The caller owns normalized, account-scoped local data and applies remote merges
 * without scheduling a follow-up itself.
 */
export function createCloud({
  getData, applyData, mergeData, onStatus = () => {}, loadClient = loadSupabase,
}) {
  let clientPromise;
  let user = null, generation = 0, error = '', lastSync = null, timer = null, active = null;
  const owner = () => user?.id ?? null;
  const notify = () => onStatus({user, busy:active?.generation === generation, error, lastSync});
  const fail = failure => { error = failure?.message || String(failure); };
  const stopTimer = () => { clearTimeout(timer); timer = null; };

  function setUser(next) {
    if (owner() !== (next?.id ?? null)) {
      generation++;
      stopTimer();
      lastSync = null;
    }
    user = next;
    error = '';
    notify();
  }

  function connect() {
    if (!clientPromise) {
      clientPromise = Promise.resolve().then(loadClient).then(client => {
        client.auth.onAuthStateChange?.((event, session) => {
          // Supabase runs this callback under its session lock.
          if (user && (event === 'SIGNED_OUT' || (session?.user && session.user.id !== owner()))) {
            setUser(null);
          }
        });
        return client;
      }).catch(failure => {
        clientPromise = null;
        throw failure;
      });
    }
    return clientPromise;
  }

  function guard(job) {
    if (job.generation !== generation || job.owner !== owner()) {
      throw new Error('账号已切换，请重新同步');
    }
  }

  async function reconcile(client, job) {
    for (let attempt = 0; attempt < RETRIES; attempt++) {
      guard(job);
      const current = resultData(await client.from(SUPABASE.table)
        .select('data,updated_at').eq('user_id', job.owner).maybeSingle());
      guard(job);
      const payload = current?.data ?? {};
      if (typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('云端存档格式无效');
      }
      const local = getData(job.owner);
      const remote = payload[CLOUD_FIELD];
      const merged = mergeData(local, remote);
      if (!sameJson(local, merged)) {
        applyData(job.owner, merged);
      }
      if (sameJson(remote, merged) ||
          (remote === undefined && sameJson(mergeData(undefined, undefined), merged))) return;

      const previous = current ? Date.parse(current.updated_at) : 0;
      const updated_at = new Date(Math.max(Date.now(), (previous || 0) + 1)).toISOString();
      const row = {data:{...payload, [CLOUD_FIELD]:merged}, updated_at};
      guard(job);
      if (current) {
        const changed = resultData(await client.from(SUPABASE.table).update(row)
          .eq('user_id', job.owner).eq('updated_at', current.updated_at).select('user_id'));
        guard(job);
        if (changed?.length) return;
      } else {
        const result = await client.from(SUPABASE.table).insert({...row, user_id:job.owner});
        guard(job);
        if (result.error?.code === '23505') continue;
        resultData(result);
        return;
      }
    }
    throw new Error('另一台设备正在更新进度，请稍后同步');
  }

  function sync() {
    const id = owner();
    if (!id) return Promise.resolve(false);
    stopTimer();
    if (active?.generation === generation) {
      active.again = true;
      return active.promise;
    }
    const job = {owner:id, generation, again:false};
    active = job;
    job.promise = (async () => {
      try {
        const client = await connect();
        guard(job);
        // Verify the session's account before any table read or write.
        const account = resultData(await client.auth.getUser())?.user;
        guard(job);
        if (account?.id !== job.owner) throw new Error('当前登录已失效，请重新登录');
        do {
          job.again = false;
          await reconcile(client, job);
        } while (job.again);
        guard(job);
        error = '';
        lastSync = Date.now();
        return true;
      } catch (failure) {
        if (job.generation === generation) fail(failure);
        return false;
      } finally {
        if (active === job) active = null;
        if (job.generation === generation) notify();
      }
    })();
    notify();
    return job.promise;
  }

  function scheduleSync() {
    if (!owner()) return;
    if (active?.generation === generation) {
      active.again = true;
      return;
    }
    if (!timer) timer = setTimeout(sync, SYNC_DELAY);
  }

  /** Replace the account's study namespace instead of merging, for an explicit reset. */
  async function reset(cleared) {
    const id = owner();
    if (!id) return false;
    stopTimer();
    const job = {owner:id, generation};
    try {
      const client = await connect();
      guard(job);
      const account = resultData(await client.auth.getUser())?.user;
      guard(job);
      if (account?.id !== job.owner) throw new Error('当前登录已失效，请重新登录');
      for (let attempt = 0; attempt < RETRIES; attempt++) {
        guard(job);
        const current = resultData(await client.from(SUPABASE.table)
          .select('data,updated_at').eq('user_id', job.owner).maybeSingle());
        guard(job);
        const payload = current?.data ?? {};
        if (typeof payload !== 'object' || Array.isArray(payload)) {
          throw new Error('云端存档格式无效');
        }
        const previous = current ? Date.parse(current.updated_at) : 0;
        const updated_at = new Date(Math.max(Date.now(), (previous || 0) + 1)).toISOString();
        const row = {data:{...payload, [CLOUD_FIELD]:cleared}, updated_at};
        guard(job);
        if (current) {
          const changed = resultData(await client.from(SUPABASE.table).update(row)
            .eq('user_id', job.owner).eq('updated_at', current.updated_at).select('user_id'));
          guard(job);
          if (changed?.length) break;
        } else {
          const result = await client.from(SUPABASE.table).insert({...row, user_id:job.owner});
          guard(job);
          if (result.error?.code === '23505') continue;
          resultData(result);
          break;
        }
        if (attempt === RETRIES - 1) throw new Error('另一台设备正在更新进度，请稍后重置');
      }
      error = '';
      lastSync = Date.now();
      return true;
    } catch (failure) {
      if (job.generation === generation) fail(failure);
      throw failure;
    } finally {
      notify();
    }
  }

  async function restore() {    const start = generation;
    try {
      const client = await connect();
      const session = resultData(await client.auth.getSession())?.session;
      if (start !== generation) return user;
      setUser(session?.user ?? null);
      if (user) await sync();
    } catch (failure) {
      if (start === generation) {
        fail(failure);
        notify();
      }
    }
    return user;
  }

  async function authorize(method, email, password) {
    try {
      const client = await connect();
      const data = resultData(await client.auth[method]({email, password}));
      if (data?.session?.user) {
        setUser(data.session.user);
        await sync();
      }
      return data;
    } catch (failure) {
      fail(failure);
      notify();
      throw failure;
    }
  }

  async function signOut() {
    if (owner()) await sync();
    try {
      const client = await connect();
      resultData(await client.auth.signOut({scope:'local'}));
      setUser(null);
    } catch (failure) {
      fail(failure);
      notify();
      throw failure;
    }
  }

  return {
    restore, owner, sync, scheduleSync, signOut, reset,
    signIn:(email, password) => authorize('signInWithPassword', email, password),
    signUp:(email, password) => authorize('signUp', email, password),
  };
}
