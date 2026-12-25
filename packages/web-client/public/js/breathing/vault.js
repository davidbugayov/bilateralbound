'use strict'
window.practiceVault = (() => {
  let db, device
  function database() {
    return (db ??= new Promise((resolve, reject) => {
      const open = window.indexedDB.open('practice-v1', 1)
      open.onupgradeneeded = () => {
        open.result.createObjectStore('device')
        open.result.createObjectStore('audio')
      }
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    }))
  }
  async function transaction(store, write, action) {
    const connection = await database()
    return new Promise((resolve, reject) => {
      const tx = connection.transaction(store, write ? 'readwrite' : 'readonly')
      const request = action(tx.objectStore(store))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error)
    })
  }
  async function keys() {
    const read = () => transaction('device', false, (s) => s.get('key'))
    const saved = await read().catch(() => null)
    if (saved) return saved
    const pair = await window.crypto.subtle.generateKey(
      {
        name: 'RSA-OAEP',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256'
      },
      false,
      ['unwrapKey', 'wrapKey']
    )
    try {
      await transaction('device', true, (s) => s.add(pair, 'key'))
      return await read()
    } catch (error) {
      if (error.name === 'ConstraintError') return read()
      // Private browsing may allow playback without persistent storage.
      return pair
    }
  }
  async function decrypt(file, packet, privateKey) {
    const subtle = window.crypto.subtle
    const key = await subtle.unwrapKey(
      'raw',
      packet.slice(0, 256),
      privateKey,
      'RSA-OAEP',
      'AES-GCM',
      false,
      ['decrypt']
    )
    return subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: packet.slice(256, 268),
        additionalData: new window.TextEncoder().encode(file)
      },
      key,
      packet.slice(268)
    )
  }
  async function load(file, progress, signal) {
    const { publicKey, privateKey } = await (device ??= keys())
    const cached = await transaction('audio', false, (s) => s.get(file)).catch(
      () => null
    )
    if (cached) {
      try {
        return await decrypt(file, cached, privateKey)
      } catch {
        await remove(file)
      }
    }
    const { n } = await window.crypto.subtle.exportKey('jwk', publicKey)
    const response = await window.csrfFetch('/api/practice/audio/' + file, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ n }),
      signal
    })
    if (!response.ok) throw Error('audio')
    let packet
    const size = Number(response.headers.get('Content-Length'))
    if (progress && size && response.body) {
      const reader = response.body.getReader()
      const chunks = []
      let received = 0
      for (;;) {
        // eslint-disable-next-line no-await-in-loop -- consume one stream in order
        const { value, done } = await reader.read()
        if (done) break
        chunks.push(value)
        received += value.length
        progress(Math.min(1, received / size))
      }
      packet = await new window.Blob(chunks).arrayBuffer()
    } else packet = await response.arrayBuffer()
    const bytes = await decrypt(file, packet, privateKey)
    if (progress) {
      if (!(await transaction('device', false, (s) => s.get('key'))))
        throw Error('storage')
      await transaction('audio', true, (s) => s.put(packet, file))
    }
    return bytes
  }
  const remove = (file) => transaction('audio', true, (s) => s.delete(file))
  const list = () => transaction('audio', false, (s) => s.getAllKeys())
  return { load, remove, list }
})()
