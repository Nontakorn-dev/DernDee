// Lifecycle scopes. Every timer, animation frame, DOM listener and Web Animation the app
// starts belongs to a scope; disposing the scope cancels all of it at once, so nothing from a
// closed game or an old round can fire into the next one. Levels used by the app:
//   app scope → run scope (one per opened game, owns the HUD) → round scope (start / replay).
// This is the only module allowed to call the browser timer functions directly.
const T = globalThis;
const raf = (fn) => (typeof T.requestAnimationFrame === 'function' ? T.requestAnimationFrame(fn) : T.setTimeout(() => fn(Date.now()), 16));
const caf = (id) => (typeof T.cancelAnimationFrame === 'function' ? T.cancelAnimationFrame(id) : T.clearTimeout(id));
const NOOP = () => {};

export function createScope(name = 'scope') {
  let disposed = false;
  const cleanups = new Set();

  // register a cleanup; returns a function that runs it early (and unregisters it)
  const add = (fn) => {
    if (disposed) { try { fn(); } catch (e) { console.error(e); } return NOOP; }
    let done = false;
    const run = () => { if (done) return; done = true; cleanups.delete(run); fn(); };
    cleanups.add(run);
    return run;
  };
  // forget a cleanup without running it (the thing it guards already finished)
  const forget = (run) => { cleanups.delete(run); };

  const scope = {
    name,
    get disposed() { return disposed; },
    get size() { return cleanups.size; },
    add,

    timeout(fn, ms = 0) {
      if (disposed) return NOOP;
      let cancel = NOOP;
      const id = T.setTimeout(() => { forget(cancel); fn(); }, ms);
      cancel = add(() => T.clearTimeout(id));
      return cancel;
    },

    interval(fn, ms) {
      if (disposed) return NOOP;
      const id = T.setInterval(fn, ms);
      return add(() => T.clearInterval(id));
    },

    raf(fn) {
      if (disposed) return NOOP;
      let cancel = NOOP;
      const id = raf((t) => { forget(cancel); fn(t); });
      cancel = add(() => caf(id));
      return cancel;
    },

    listen(target, type, fn, opts) {
      if (disposed || !target) return NOOP;
      target.addEventListener(type, fn, opts);
      return add(() => target.removeEventListener(type, fn, opts));
    },

    // a Web Animation: cancelled on dispose, forgotten when it ends by itself
    track(animation) {
      if (!animation) return animation;
      if (disposed) { try { animation.cancel(); } catch { /* already gone */ } return animation; }
      const cancel = add(() => { try { animation.cancel(); } catch { /* already gone */ } });
      const end = () => forget(cancel);
      if (animation.finished?.then) animation.finished.then(end, end);
      return animation;
    },

    // resolves true after ms, or false as soon as the scope is disposed
    sleep(ms) {
      return new Promise((resolve) => {
        if (disposed) { resolve(false); return; }
        let settle = NOOP;
        const id = T.setTimeout(() => { forget(settle); resolve(true); }, ms);
        settle = add(() => { T.clearTimeout(id); resolve(false); });
      });
    },

    // a nested scope, disposed with this one (or on its own, earlier)
    child(childName = name + '/child') {
      const c = createScope(childName);
      const off = add(() => c.dispose());
      c.add(() => forget(off));
      return c;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      const list = [...cleanups].reverse();
      cleanups.clear();
      for (const fn of list) { try { fn(); } catch (e) { console.error(e); } }
    },
  };
  return scope;
}
