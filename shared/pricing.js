// Pricing rules shared by the server and both apps, so a quote is always the same everywhere.
export const DAY = 86400000;
const GRACE = 60 * 60000; // one hour late is not billed as another day

export function rentalDays(start, end) {
  const ms = new Date(end) - new Date(start);
  if (!(ms > 0)) return 1;
  return Math.max(1, Math.ceil((ms - GRACE) / DAY));
}

// The tier with the highest min_days that the rental still reaches.
export function pickTier(tiers, days) {
  return [...(tiers || [])]
    .filter((t) => t.active !== 0 && days >= t.min_days)
    .sort((a, b) => b.min_days - a.min_days)[0] || null;
}

export function tierRate(vehicle, tier) {
  return Math.round((vehicle.daily_rate || 0) * (1 - (tier?.discount_pct || 0) / 100));
}

// customRate is the negotiated per-day price; when given it replaces the tier price.
export function quote(vehicle, tiers, days, customRate) {
  const tier = pickTier(tiers, days);
  const list = vehicle.daily_rate || 0;
  const tRate = tierRate(vehicle, tier);
  const rate = Number(customRate) > 0 ? Math.round(Number(customRate)) : tRate;
  const kmPerDay = tier?.km_per_day || vehicle.km_per_day || 0;
  return {
    days,
    tier_name: tier?.name || 'Daily',
    list_rate: list,
    tier_rate: tRate,
    rate_per_day: rate,
    discount_pct: list ? Math.round((1 - rate / list) * 1000) / 10 : 0,
    rental: rate * days,
    savings: Math.max(0, (list - rate) * days),
    deposit: vehicle.deposit || 0,
    km_per_day: kmPerDay,
    km_limit: kmPerDay * days,
    extra_km_rate: vehicle.extra_km_rate || 0,
  };
}
