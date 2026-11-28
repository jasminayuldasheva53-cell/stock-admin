import { addDays } from '../util.js';
import { listProducts } from './products.js';
import { expiryOverview } from './expiry.js';
import { productSales, seriesFor, stockNow, summaryFor } from './reports.js';
import { saleSuggestions } from '../ai/advisor.js';

/** Dashboard uchun yig'ma ma'lumot (hammasi bazadan) */
export function dashboard(db, today) {
  const monthStart = `${today.slice(0, 8)}01`;
  const products = listProducts(db, today);
  const lowStock = products
    .filter((p) => p.stock <= p.min_stock)
    .sort((a, b) => a.stock / (a.min_stock || 1) - b.stock / (b.min_stock || 1));

  const exp = expiryOverview(db, today);
  const suggestions = saleSuggestions(db, today);
  const pendingPromos = db.prepare(`SELECT COUNT(*) n FROM promotions WHERE status='taklif'`).get().n;
  const activePromos = db.prepare(`SELECT COUNT(*) n FROM promotions WHERE status='tasdiqlangan'`).get().n;

  const top = productSales(db, addDays(today, -29), today)
    .filter((p) => p.qty > 0)
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 6);

  const recent = db
    .prepare(
      `SELECT s.id, s.code, s.date, s.total, s.payment_type, s.status, s.refunded, s.customer_name, u.name AS seller_name,
         (SELECT COUNT(*) FROM sale_items WHERE sale_id=s.id) AS items_count
       FROM sales s LEFT JOIN users u ON u.id=s.seller_id ORDER BY s.date DESC, s.id DESC LIMIT 8`,
    )
    .all();

  const stock = stockNow(db, today);
  return {
    today,
    stats: {
      products_count: products.length,
      stock_value: stock.value,
      retail_value: stock.retail_value,
      today: summaryFor(db, today, today),
      month: summaryFor(db, monthStart, today),
      low_stock_count: lowStock.length,
      out_of_stock_count: lowStock.filter((p) => p.stock <= 0).length,
    },
    low_stock: lowStock.slice(0, 8),
    expiry: {
      expired: { batches: exp.expired.batches, products: exp.expired.products, value: exp.expired.value, quarantine: exp.expired.quarantine },
      windows: exp.windows,
      urgent: exp.urgent.slice(0, 8),
    },
    suggestions: suggestions.slice(0, 5),
    suggestions_total: suggestions.length,
    promotions: { pending: pendingPromos, active: activePromos },
    series: seriesFor(db, addDays(today, -13), today, 'day'),
    top_products: top,
    recent_sales: recent,
  };
}
