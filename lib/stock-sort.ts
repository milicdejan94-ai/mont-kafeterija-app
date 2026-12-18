// Sort only the filtered display rows; never mutate the stock received from Supabase.
export type StockOrder = 'quantity-desc' | 'quantity-asc' | 'name';

const byName = new Intl.Collator('bs-BA', { sensitivity: 'base' });

export function stockList<T extends Record<string, unknown>>(
  rows: readonly T[],
  location: string,
  query: string,
  order: StockOrder,
): T[] {
  const search = query.toLowerCase();
  return rows
    .filter(row => row.location === location && String(row.name).toLowerCase().includes(search))
    .sort((a, b) => {
      const alphabetical = byName.compare(String(a.name), String(b.name));
      if (order === 'name') return alphabetical;
      const aq = Number(a.quantity), bq = Number(b.quantity);
      const aValid = Number.isFinite(aq), bValid = Number.isFinite(bq);
      if (!aValid || !bValid) {
        return aValid === bValid ? alphabetical : aValid ? -1 : 1;
      }
      const difference = order === 'quantity-asc' ? aq - bq : bq - aq;
      return difference || alphabetical;
    });
}
