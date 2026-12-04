const backgroundStages = new Set(['calendar_plan', 'forum_post', 'forum_reply', 'diary', 'inspiration', 'summary']);
const limit = (name, value) => {
  if (!Number.isSafeInteger(value) || value < 1 || value > 64) throw new TypeError('Invalid model concurrency: ' + name);
  return value;
};
function entries(value, name, validate) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid model concurrency: ' + name);
  return new Map(Object.entries(value).map(([key, val]) => [key, validate(key, val)]));
}

export function retryAfterMs(header) {
  if (!header) return undefined;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

// One instance per Host. Acquire a slot only at the leaf that sends a physical
// request. A parent waiting for tools, chapter maps or another model holds none.
export class ModelAdmission {
  constructor({global = 4, perProvider = 2, groups = {}, providerLimits = {}, routeLimits = {}} = {}) {
    this.global = limit('global', global);
    this.perProvider = limit('perProvider', perProvider);
    this.groups = entries(groups, 'groups', (key, group) => {
      if (typeof group !== 'string' || !group.trim()) throw new TypeError('Invalid provider group: ' + key);
      return group;
    });
    this.providerLimits = entries(providerLimits, 'providerLimits', limit);
    this.routeLimits = entries(routeLimits, 'routeLimits', limit);
    this.pending = [];
    this.active = new Set();
    this.cooldowns = new Map();
    this.foregroundBurst = 0;
  }

  async run({provider, model, stage}, signal, send) {
    signal?.throwIfAborted();
    const group = this.groups.get(provider) ?? provider;
    const ticket = {group, route: provider + '/' + model, background: backgroundStages.has(stage), queued: performance.now()};
    await new Promise((resolve, reject) => {
      ticket.admit = () => {
        signal?.removeEventListener('abort', cancel);
        resolve();
      };
      const cancel = () => {
        this.pending.splice(this.pending.indexOf(ticket), 1);
        reject(signal.reason);
        this.drain();
      };
      signal?.addEventListener('abort', cancel, {once:true});
      this.pending.push(ticket);
      this.drain();
    });
    try {
      signal?.throwIfAborted();
      return await send({queueMs: performance.now() - ticket.queued, admittedAt: Date.now(), lane: ticket.background ? 'background' : 'foreground'});
    } catch (error) {
      if (error?.code === 'RATE_LIMIT' || /(?:^|_)HTTP_429$/.test(error?.code ?? '')) {
        const hint = error.providerRetryAfterMs;
        const until = performance.now() + (Number.isFinite(hint) && hint > 0 ? hint : 1000);
        this.cooldowns.set(group, Math.max(this.cooldowns.get(group) ?? 0, until));
      }
      throw error;
    } finally {
      this.active.delete(ticket);
      this.drain();
    }
  }

  drain() {
    clearTimeout(this.timer);
    const now = performance.now();
    for (const [group, until] of this.cooldowns) if (until <= now) this.cooldowns.delete(group);
    while (this.pending.length && this.active.size < this.global) {
      const active = [...this.active];
      const eligible = ticket => {
        const groupLimit = this.providerLimits.get(ticket.group) ?? this.perProvider;
        const groupActive = active.filter(job => job.group === ticket.group);
        if (this.cooldowns.has(ticket.group) || groupActive.length >= groupLimit) return false;
        if (active.filter(job => job.route === ticket.route).length >= (this.routeLimits.get(ticket.route) ?? this.global)) return false;
        // Leave headroom for foreground work even if background arrives first.
        if (ticket.background && (active.filter(job => job.background).length >= Math.max(1, this.global - 1)
          || groupActive.filter(job => job.background).length >= Math.max(1, groupLimit - 1))) return false;
        return true;
      };
      const foreground = this.pending.find(job => !job.background && eligible(job));
      const background = this.pending.find(job => job.background && eligible(job));
      const next = background && (!foreground || this.foregroundBurst >= 4) ? background : foreground ?? background;
      if (!next) break;
      this.foregroundBurst = background && next === foreground ? this.foregroundBurst + 1 : 0;
      this.pending.splice(this.pending.indexOf(next), 1);
      this.active.add(next);
      next.admit();
    }
    // A cooldown may be the sole blocker even when nothing is active.
    const wakes = this.pending.map(job => this.cooldowns.get(job.group)).filter(Number.isFinite);
    if (wakes.length) this.timer = setTimeout(() => this.drain(), Math.min(2147483647, Math.max(1, Math.ceil(Math.min(...wakes) - now))));
  }
}
