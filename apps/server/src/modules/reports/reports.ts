import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/pool.js';
import { withTenant } from '../../db/tenant.js';
import { tenantOf } from '../../lib/http.js';

export async function overview(db: Db) {
  const one = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0];
  const paidStatuses = "('paid','processing','shipped','ready_for_pickup','delivered','fulfilled')";
  const rev = await one(`SELECT coalesce(sum(total_minor) FILTER (WHERE created_at > now() - interval '7 days'),0)::bigint AS d7, coalesce(sum(total_minor) FILTER (WHERE created_at > now() - interval '30 days'),0)::bigint AS d30,
    count(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS n30, coalesce(avg(total_minor),0)::bigint AS aov FROM orders WHERE status IN ${paidStatuses} OR (payment_method = 'cod' AND status IN ('processing','shipped','delivered'))`);
  const daily = (await db.query(`SELECT to_char(d, 'YYYY-MM-DD') AS day, coalesce(sum(o.total_minor),0)::bigint AS revenue, count(o.id)::int AS orders
    FROM generate_series(current_date - 13, current_date, interval '1 day') d LEFT JOIN orders o ON o.created_at::date = d::date AND o.status IN ${paidStatuses} GROUP BY d ORDER BY d`)).rows;
  return {
    revenue: { last7Minor: Number(rev.d7), last30Minor: Number(rev.d30), orders30: rev.n30, avgOrderMinor: Number(rev.aov), currency: 'RSD', daily },
    ordersByStatus: (await db.query('SELECT status, count(*)::int AS n FROM orders GROUP BY status')).rows,
    inbox: await one(`SELECT count(*) FILTER (WHERE status = 'waiting_owner')::int AS waiting_owner, count(*) FILTER (WHERE status = 'open')::int AS open, count(*)::int AS total FROM conversations`),
    messages: await one(`SELECT count(*) FILTER (WHERE direction = 'inbound' AND created_at > now() - interval '7 days')::int AS inbound7, count(*) FILTER (WHERE direction = 'outbound' AND created_at > now() - interval '7 days')::int AS outbound7,
      count(*) FILTER (WHERE delivery_status = 'failed')::int AS failed, count(*) FILTER (WHERE delivery_status = 'blocked')::int AS blocked FROM messages`),
    customers: await one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS new30 FROM customers`),
    approvalsPending: (await one("SELECT count(*)::int AS n FROM action_requests WHERE status = 'needs_approval'")).n,
    tasks: (await db.query("SELECT kind, severity, count(*)::int AS n FROM tasks WHERE status = 'open' GROUP BY kind, severity")).rows,
    lowStock: (await db.query("SELECT p.id, p.name, i.on_hand, i.reserved FROM products p JOIN inventory_levels i ON i.product_id = p.id WHERE p.status = 'active' AND i.on_hand - i.reserved <= 3 ORDER BY i.on_hand LIMIT 10")).rows,
    topProducts: (await db.query(`SELECT l.name, sum(l.qty)::int AS qty, sum(l.qty * l.unit_price_minor)::bigint AS revenue FROM order_lines l JOIN orders o ON o.id = l.order_id WHERE o.status IN ${paidStatuses} GROUP BY l.name ORDER BY revenue DESC LIMIT 5`)).rows,
    sites: (await db.query('SELECT id, name, slug, published_version_id IS NOT NULL AS published FROM sites')).rows,
    agentActivity: (await db.query("SELECT actor_id AS agent, status, count(*)::int AS n FROM action_requests WHERE actor_type = 'agent' AND created_at > now() - interval '7 days' GROUP BY actor_id, status")).rows,
    automations: await one("SELECT count(*) FILTER (WHERE state = 'enabled')::int AS enabled, count(*) FILTER (WHERE state = 'proposed')::int AS proposed FROM automations"),
    brain: await one("SELECT count(*) FILTER (WHERE status = 'confirmed')::int AS confirmed, count(*) FILTER (WHERE status = 'unverified')::int AS unverified FROM brain_facts"),
    emergencyStop: (await one('SELECT emergency_stop FROM businesses WHERE id = app_business_id()')).emergency_stop,
  };
}
export function reportRoutes(app: FastifyInstance) {
  app.get('/api/b/:businessId/reports/overview', async (req) => withTenant(tenantOf(req), (db) => overview(db)));
}
