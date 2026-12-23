import { Component, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Subscription } from 'rxjs';

type Product = { id: number; name: string; price: number; stock: number };
type Quote = { subtotal: number; shipping: number; total: number };
type Order = Quote & { id: number; status: string };

@Component({
  selector: 'app-root',
  imports: [CurrencyPipe],
  template: `
  <main>
    <section>
      <h1>Stationery counter</h1>
      @for (p of products(); track p.id) {
        <div class="row">
          <span>{{ p.name }}<br><small>{{ p.stock }} in stock</small></span>
          <span>{{ p.price / 100 | currency }}</span>
          <button (click)="set(p, qty(p.id) + 1)" [disabled]="busy() || qty(p.id) >= p.stock">Add to cart</button>
        </div>
      }
    </section>
    <aside>
      <h2>Your cart</h2>
      @for (p of products(); track p.id) {
        @if (qty(p.id)) {
          <div class="row">
            <span>{{ p.name }}</span>
            <input #q type="number" min="1" [max]="p.stock" [value]="qty(p.id)" [disabled]="busy()"
              [attr.aria-label]="'Quantity of ' + p.name" (change)="set(p, q.valueAsNumber); q.value = '' + qty(p.id)">
            <button (click)="set(p, 0)" [disabled]="busy()">Remove</button>
          </div>
        }
      } 
      @if (!cart().size) { <p>Your cart is empty. Add something from the list.</p> }
      @if (quote(); as t) {
        <p class="row"><span>Subtotal</span> {{ t.subtotal / 100 | currency }}</p>
        <p class="row"><span>Shipping (free from $50)</span> {{ t.shipping / 100 | currency }}</p>
        <p class="row"><strong>Total</strong> <strong>{{ t.total / 100 | currency }}</strong></p>
        <button (click)="checkout()" [disabled]="busy()">Place order</button>
      }
      @if (error()) { <p role="alert">{{ error() }}</p> }
      @if (order(); as o) {
        <h2>Order {{ o.id }}</h2>
        <p>{{ o.total / 100 | currency }}, status: {{ o.status }}</p>
        @if (o.status === 'PENDING') { <button (click)="status('PAID')">Simulate payment</button> }
        @if (o.status === 'PENDING' || o.status === 'PAID') { <button (click)="status('CANCELLED')">Cancel order</button> }
      }
    </aside>
  </main>`
})
export class App {
  private http = inject(HttpClient);
  products = signal<Product[]>([]);
  cart = signal(new Map<number, number>());
  quote = signal<Quote | null>(null);
  order = signal<Order | null>(null);
  error = signal('');
  busy = signal(false);
  private key = '';
  private pending?: Subscription;

  constructor() { this.load(); }

  load() {
    this.http.get<Product[]>('/api/products').subscribe({ next: p => this.products.set(p), error: e => this.show(e) });
  }
  qty(id: number) { return this.cart().get(id) ?? 0; }
  private items() { return [...this.cart()].map(([productId, quantity]) => ({ productId, quantity })); }
  private show(e: HttpErrorResponse) { this.error.set(e.error?.error ?? 'Cannot reach the shop. Try again.'); }

  set(p: Product, n: number) {
    const next = new Map(this.cart());
    const quantity = Math.min(Math.floor(n) || 0, p.stock, 99);
    quantity > 0 ? next.set(p.id, quantity) : next.delete(p.id);
    this.cart.set(next);
    this.key = crypto.randomUUID(); // new cart, new key; retries reuse it
    this.refreshQuote();
  }

  private refreshQuote() {
    this.pending?.unsubscribe(); // drop stale responses
    this.quote.set(null);
    this.error.set('');
    if (this.cart().size)
      this.pending = this.http.post<Quote>('/api/quote', { items: this.items() })
        .subscribe({ next: q => this.quote.set(q), error: e => this.show(e) });
  }

  checkout() {
    this.busy.set(true);
    this.http.post<Order>('/api/orders', { items: this.items() }, { headers: { 'Idempotency-Key': this.key } }).subscribe({
      next: o => { this.order.set(o); this.cart.set(new Map()); this.quote.set(null); this.busy.set(false); this.load(); },
      error: e => { this.show(e); this.busy.set(false); this.load(); }
    });
  }

  status(status: string) {
    this.http.patch<Order>(`/api/orders/${this.order()!.id}/status`, { status })
      .subscribe({ next: o => { this.order.set(o); this.load(); this.refreshQuote(); }, error: e => this.show(e) });
  }
}
