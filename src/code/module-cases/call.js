// One new worker per invocation. The startup message is sent before importing
// the module. Only this lexical closure holds the reply port. Do not accept
// a verdict, JSON string, console output or a global postMessage as proof.
'use strict'
self.addEventListener(
  'message',
  ({ data, ports }) => {
    const send = ports[0].postMessage.bind(ports[0])
    const { program, name, args, limits } = data
    const url = URL.createObjectURL(new Blob([program], { type: 'text/javascript' }))
    const revoke = URL.revokeObjectURL.bind(URL)
    const descriptor = Object.getOwnPropertyDescriptor
    const own = Object.hasOwn
    const keys = Reflect.ownKeys
    const proto = Object.getPrototypeOf
    const call = Reflect.apply
    const object = Object.prototype,
      array = Array.prototype
    const isArray = Array.isArray
    const finite = Number.isFinite,
      integer = Number.isInteger,
      safe = Number.isSafeInteger
    const excess = {}
    for (const key of ['log', 'warn', 'error', 'info', 'table', 'debug', 'trace', 'dir'])
      console[key] = () => {}

    // Reject accessors, custom prototypes, sparse arrays, unsupported numbers
    // and non-JSON members rather than silently coercing them to null. Posting
    // the original value still subjects it to the browser's structured clone.
    let nodes = 0,
      units = 0
    const path = new WeakSet()
    const visited = path.has.bind(path),
      enter = path.add.bind(path),
      leave = path.delete.bind(path)
    function admissible(value, depth) {
      if (++nodes > limits.nodes || depth > limits.depth) throw excess
      if (value === null || typeof value === 'boolean') return true
      if (typeof value === 'string') {
        if ((units += value.length) > limits.units) throw excess
        return true
      }
      if (typeof value === 'number') return finite(value) && (!integer(value) || safe(value))
      if (typeof value !== 'object' || visited(value)) return false
      enter(value)
      const list = isArray(value)
      const kind = proto(value)
      if (list ? kind !== array : kind !== object && kind !== null) return false
      const members = keys(value)
      if (members.length > limits.nodes + 1) throw excess
      if (list && descriptor(value, 'length').value + 1 !== members.length) return false
      for (let i = 0; i < members.length; i++) {
        const key = members[i]
        if (typeof key !== 'string') return false
        if (list && key === 'length') continue
        if (list && key !== '' + i) return false
        if ((units += key.length) > limits.units) throw excess
        const item = descriptor(value, key)
        if (!item || !item.enumerable || !own(item, 'value') || !admissible(item.value, depth + 1))
          return false
      }
      leave(value)
      return true
    }

    setTimeout(async () => {
      let module
      try {
        module = (await import(url)).default
      } catch {
        send('load')
        return
      } finally {
        revoke(url)
      }
      let actual
      try {
        const entry = module == null ? undefined : descriptor(module, name)
        // TypeScript emits a live getter for a named re-export. Resolve only
        // this explicitly selected own name; never traverse member paths.
        const fn = !entry
          ? undefined
          : own(entry, 'value')
            ? entry.value
            : own(entry, 'get') && typeof entry.get === 'function'
              ? call(entry.get, module, [])
              : undefined
        if (typeof fn !== 'function') {
          send('missing')
          return
        }
        actual = await call(fn, undefined, args)
      } catch {
        send('threw')
        return
      }
      try {
        if (actual === undefined) send('empty')
        else if (!admissible(actual, 0)) send('invalid')
        else send({ value: actual })
      } catch (error) {
        send(error === excess ? 'large' : 'invalid')
      }
    }, 0)
  },
  { once: true },
)
