// Orders saved in a JSON file (Node server). The Worker keeps them in D1 instead.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Order, OrderRepo } from './service';

export class OrderStore implements OrderRepo {
  private orders: Record<string, Order> = {};

  constructor(private file: string | null) {
    if (file) {
      try {
        this.orders = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        /* no orders yet */
      }
    }
  }

  private save() {
    if (!this.file) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.orders, null, 1), { mode: 0o600 });
    renameSync(`${this.file}.tmp`, this.file);
  }

  get(id: string): Order | undefined {
    return this.orders[id];
  }
  byProviderRef(ref: string): Order | undefined {
    return Object.values(this.orders).find((o) => o.providerRef === ref);
  }
  put(o: Order) {
    this.orders[o.orderId] = o;
    this.save();
  }
  recent(limit = 100): Order[] {
    return Object.values(this.orders).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }
  summary() {
    const paid = Object.values(this.orders).filter((o) => o.status === 'paid');
    const byCurrency: Record<string, number> = {};
    for (const o of paid) byCurrency[o.currency] = (byCurrency[o.currency] ?? 0) + o.amountMinor;
    return { paidCount: paid.length, pendingCount: Object.values(this.orders).filter((o) => o.status === 'pending').length, revenueMinor: byCurrency };
  }
}

