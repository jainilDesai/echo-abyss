/** Binary min-heap of integer ids keyed by float cost. Stale duplicates are the caller's concern. */
export class MinHeap {
  #ids = new Int32Array(1 << 14);
  #keys = new Float32Array(1 << 14);
  size = 0;

  clear(): void {
    this.size = 0;
  }

  push(id: number, key: number): void {
    if (this.size === this.#ids.length) {
      const ids = new Int32Array(this.size * 2);
      const keys = new Float32Array(this.size * 2);
      ids.set(this.#ids);
      keys.set(this.#keys);
      this.#ids = ids;
      this.#keys = keys;
    }
    const ids = this.#ids, keys = this.#keys;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p]! <= key) break;
      ids[i] = ids[p]!;
      keys[i] = keys[p]!;
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }

  pop(): number {
    const ids = this.#ids, keys = this.#keys;
    const top = ids[0]!;
    const n = --this.size;
    const id = ids[n]!, key = keys[n]!;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && keys[c + 1]! < keys[c]!) c++;
      if (keys[c]! >= key) break;
      ids[i] = ids[c]!;
      keys[i] = keys[c]!;
      i = c;
    }
    ids[i] = id;
    keys[i] = key;
    return top;
  }
}
