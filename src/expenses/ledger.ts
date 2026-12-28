/** Equal shares in whole cents. The leftover cents go one each to the first ones. */
export function splitCents(cents: number, people: number): number[] {
  const share = Math.floor(cents / people);
  const leftover = cents % people;
  return Array.from({ length: people }, (_, index) => share + (index < leftover ? 1 : 0));
}

export interface Debt {
  fromId: string;
  toId: string;
  cents: number;
}

/**
 * Payments that leave everybody even: whoever owes the most pays whoever is owed
 * the most. Balances add up to zero; a positive one is money to receive.
 */
export function debtsOf(balances: ReadonlyMap<string, number>): Debt[] {
  const people = [...balances].map(([id, cents]) => ({ id, cents: Math.abs(cents), sign: cents }));
  const side = (positive: boolean) =>
    people
      .filter(({ sign }) => (positive ? sign > 0 : sign < 0))
      // The id only makes the result the same every time.
      .sort((a, b) => b.cents - a.cents || (a.id < b.id ? -1 : 1));
  const creditors = side(true);
  const debtors = side(false);
  const debts: Debt[] = [];
  while (debtors.length > 0 && creditors.length > 0) {
    const [from] = debtors;
    const [to] = creditors;
    const cents = Math.min(from.cents, to.cents);
    debts.push({ fromId: from.id, toId: to.id, cents });
    from.cents -= cents;
    to.cents -= cents;
    if (from.cents === 0) debtors.shift();
    if (to.cents === 0) creditors.shift();
  }
  return debts;
}
