// Framework-neutral editor client. Our editor UI uses it, and a host app (React, Vue, plain JS)
// can import the same file: no DOM assumptions beyond fetch + EventSource.
//   const ed = createEditorClient('http://127.0.0.1:4317');
//   ed.subscribe((msg) => …); await ed.apply([{ type: 'setText', target, value }], { file: 'index.html' });
// Every method that edits takes an optional file ('index.html' or 'compositions/<scene>.html').
export function createEditorClient(baseUrl = '', { source = 'ui' } = {}) {
  const url = (p) => `${baseUrl}${p}`;
  const get = (p) => fetch(url(p)).then((r) => r.json());
  const post = (p, body) => fetch(url(p), { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());
  const q = (file) => (file ? `?file=${encodeURIComponent(file)}` : '');
  const send = (body) => post('/api/cmd', { source, ...body });
  return {
    files: () => get('/api/files').then((r) => r.files),
    state: (file) => get(`/api/state${q(file)}`),
    apply: (ops, note, file) => send({ ops: Array.isArray(ops) ? ops : [ops], ...(file ? { file } : {}), ...(note ? { source: `${source}: ${note}` } : {}) }),
    undo: (file) => send({ action: 'undo', ...(file ? { file } : {}) }),
    redo: (file) => send({ action: 'redo', ...(file ? { file } : {}) }),
    send,
    split: (id, at, file) => post('/api/split', { id, at, ...(file ? { file } : {}) }),
    newScene: (name, duration) => post('/api/scenes', { name, duration }),
    assets: () => get('/api/assets').then((r) => r.assets),
    /** Upload a File/Blob into the project's assets/ folder. */
    upload: (file, name = file.name) => fetch(url(`/api/assets?name=${encodeURIComponent(name)}`), { method: 'POST', body: file }).then((r) => r.json()),
    peaks: (name) => get(`/api/peaks?name=${encodeURIComponent(name)}`),
    beats: (name) => get(`/api/beats?name=${encodeURIComponent(name)}`),
    comments: () => get('/api/comments').then((r) => r.comments),
    /** { do: 'open', text, t, x, y, file, target, words } | { do: 'accept' | 'reopen' | 'withdraw', id, note } */
    comment: (body) => post('/api/comments', { source, ...body }),
    check: () => get('/api/check'),
    exportVideo: (opts = {}) => post('/api/export', opts),
    exports: () => get('/api/export').then((r) => r.jobs),
    settings: () => get('/api/settings'),
    setReviewMode: (on) => post('/api/settings', { reviewMode: !!on }),
    proposals: () => get('/api/proposals').then((r) => r.proposals),
    decide: (id, accept) => post('/api/proposals', { id, accept: !!accept }),
    compositionUrl: (rev) => url(`/project/index.html${rev != null ? `?v=${rev}` : ''}`),
    assetUrl: (path) => url(`/project/${path}`),
    playerScriptUrl: () => url('/vendor/player.js'),
    /** Calls fn(msg) for every server event: edits ({ rev, source, file }) and typed events
     *  ({ type: 'export' | 'assets' | 'comments' | 'proposal' | 'proposal-closed' | 'settings', … }). onConnection(up) reports connection changes. Returns an unsubscribe function. */
    subscribe(fn, onConnection) {
      const es = new EventSource(url('/api/events'));
      es.onmessage = (m) => fn(JSON.parse(m.data));
      if (onConnection) { es.onopen = () => onConnection(true); es.onerror = () => onConnection(false); }
      return () => es.close();
    },
  };
}
