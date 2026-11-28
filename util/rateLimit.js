import { createHmac } from 'crypto';
import RateLimit from '../models/RateLimit.js';
import { getUserStore } from './userStore.js';
import { getJwtSecret } from './jwt.js';

// Limits how often something can be tried: sign-ins, sign-ups, emails asked for, AI replies, saved
// messages. With MongoDB the counts are kept there, so every copy of the app shares them and a
// restart forgets nothing (on Vercel copies start and stop as visitors come and go). Without it, on
// a local run using the user file, they live in this process's memory.
const shared = () => getUserStore()?.kind === 'mongo';

export class RateLimiter {
  // name: tells this limit's counts apart from another's in the shared collection
  constructor({ name, max, windowMs }) {
    this.name = name;
    this.max = max;
    this.windowMs = windowMs;
    this.entries = new Map();
  }

  // What is stored in place of the key, which holds an email address or a network address
  #id(key) {
    return createHmac('sha256', getJwtSecret()).update(`${this.name}|${key}`).digest('hex');
  }

  #remembered(key, now) {
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      this.entries.delete(key);
      return null;
    }
    return entry;
  }

  async #stored(key, now) {
    const entry = await RateLimit.findById(this.#id(key)).lean();
    // MongoDB removes expired entries about once a minute, so one may still be there
    return entry && entry.resetAt.getTime() > now ? { count: entry.count, resetAt: entry.resetAt.getTime() } : null;
  }

  #sweep(now) {
    if (this.entries.size < 500) return;
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= now) this.entries.delete(key);
    }
  }

  // Adds one to the key's count and returns the entry as it is now
  async #add(key) {
    const now = Date.now();
    if (!shared()) {
      this.#sweep(now);
      const entry = this.#remembered(key, now) || { count: 0, resetAt: now + this.windowMs };
      entry.count += 1;
      this.entries.set(key, entry);
      return { ...entry }; // a copy: others may add to the entry before the caller looks
    }
    // One step in the database, so attempts arriving together at different copies are all counted
    const running = { $gt: ['$resetAt', new Date(now)] };
    const count = () => RateLimit.findOneAndUpdate({ _id: this.#id(key) }, [{
      $set: {
        count: { $cond: [running, { $add: ['$count', 1] }, 1] },
        resetAt: { $cond: [running, '$resetAt', new Date(now + this.windowMs)] }
      }
    }], { upsert: true, new: true }).lean();
    let entry;
    try {
      entry = await count();
    } catch (error) {
      if (error?.code !== 11000) throw error; // two first attempts at once: the other made the entry
      entry = await count();
    }
    return { count: entry.count, resetAt: entry.resetAt.getTime() };
  }

  #refusal(entry) {
    return { limited: true, retryAfterSeconds: Math.ceil((entry.resetAt - Date.now()) / 1000) };
  }

  // For limits on every request: counts this one and says whether it is within the limit, in one
  // step, so requests that arrive together cannot all get in before any of them has been counted
  async take(key) {
    const entry = await this.#add(key);
    return entry.count > this.max ? this.#refusal(entry) : { limited: false, retryAfterSeconds: 0 };
  }

  // For limits on failures only (wrong passwords, bad links), which are not known in advance:
  // check() first, then hit() when it fails.
  // Is this key already over the limit? Does not count as an attempt.
  async check(key) {
    const now = Date.now();
    const entry = shared() ? await this.#stored(key, now) : this.#remembered(key, now);
    return entry && entry.count >= this.max ? this.#refusal(entry) : { limited: false, retryAfterSeconds: 0 };
  }

  // Count one attempt
  async hit(key) {
    await this.#add(key);
  }

  async reset(key) {
    if (shared()) await RateLimit.deleteOne({ _id: this.#id(key) });
    else this.entries.delete(key);
  }
}
