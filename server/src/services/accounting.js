export class AccountingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'AccountingError';
    this.status = status;
  }
}

/**
 * Rescale an existing list of exact splits proportionally to match a new total amountCents,
 * preserving zero-cent entries at 0 and ensuring exact sum equality.
 */
export function rescaleExactSplits(existingSplits, newAmountCents) {
  const positives = existingSplits.filter((s) => Number(s.amountCents ?? s.amount_cents) > 0);
  if (positives.length === 0) {
    return computeSplits({
      amountCents: newAmountCents,
      splitType: 'equal',
      splits: existingSplits.map((s) => ({ memberId: s.memberId ?? s.member_id })),
    });
  }
  const rescaledPositives = computeSplits({
    amountCents: newAmountCents,
    splitType: 'shares',
    splits: positives.map((s) => ({
      memberId: s.memberId ?? s.member_id,
      shareWeight: Number(s.amountCents ?? s.amount_cents),
    })),
  });
  const byId = new Map(rescaledPositives.map((s) => [s.memberId, s.amountCents]));
  return existingSplits
    .map((s) => {
      const memberId = s.memberId ?? s.member_id;
      return {
        memberId,
        amountCents: byId.get(memberId) ?? 0,
        shareWeight: 1,
      };
    })
    .sort((a, b) => a.memberId - b.memberId);
}

/**
 * Compute deterministic integer-cent splits whose sum equals amountCents exactly.
 * @param {{ amountCents: number, splitType: 'equal'|'exact'|'shares', splits: Array<{ memberId: number, amountCents?: number, shareWeight?: number }> }} params
 */
export function computeSplits({ amountCents, splitType, splits }) {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new AccountingError('Amount must be a positive integer in cents');
  }
  if (!['equal', 'exact', 'shares'].includes(splitType)) {
    throw new AccountingError('Invalid split type');
  }
  if (!Array.isArray(splits) || splits.length === 0) {
    throw new AccountingError('At least one member must be selected for the split');
  }

  const seen = new Set();
  const normalized = splits.map((s) => {
    const memberId = Number(s.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      throw new AccountingError('Invalid memberId in splits');
    }
    if (seen.has(memberId)) {
      throw new AccountingError('Duplicate member in splits');
    }
    seen.add(memberId);
    return {
      memberId,
      amountCents: s.amountCents,
      shareWeight: s.shareWeight,
    };
  });

  if (splitType === 'equal') {
    const sorted = [...normalized].sort((a, b) => a.memberId - b.memberId);
    const base = Math.floor(amountCents / sorted.length);
    let remainder = amountCents % sorted.length;
    return sorted.map((s) => {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      return {
        memberId: s.memberId,
        amountCents: base + extra,
        shareWeight: 1,
      };
    });
  }

  if (splitType === 'exact') {
    let total = 0;
    const result = normalized.map((s) => {
      const val = Number(s.amountCents);
      if (!Number.isInteger(val) || val < 0) {
        throw new AccountingError('Exact split amounts must be non-negative integer cents');
      }
      total += val;
      return {
        memberId: s.memberId,
        amountCents: val,
        shareWeight: 1,
      };
    });
    if (total !== amountCents) {
      throw new AccountingError(
        `Exact splits must sum to total amount (got ${total} cents, expected ${amountCents} cents)`
      );
    }
    return result.sort((a, b) => a.memberId - b.memberId);
  }

  // splitType === 'shares'
  let totalWeight = 0;
  const weighted = normalized.map((s) => {
    const w = Number(s.shareWeight);
    if (!Number.isFinite(w) || w <= 0) {
      throw new AccountingError('Share weights must be positive numbers');
    }
    totalWeight += w;
    return { memberId: s.memberId, shareWeight: w };
  });

  const preliminary = weighted.map((s) => {
    const exact = (amountCents * s.shareWeight) / totalWeight;
    const floored = Math.floor(exact);
    return {
      memberId: s.memberId,
      shareWeight: s.shareWeight,
      amountCents: floored,
      fraction: exact - floored,
    };
  });

  const assigned = preliminary.reduce((sum, item) => sum + item.amountCents, 0);
  let remainder = amountCents - assigned;

  // Largest fractional remainder gets +1 cent (tie-break deterministically by memberId)
  const byRemainder = [...preliminary].sort((a, b) => {
    if (Math.abs(b.fraction - a.fraction) > 1e-12) {
      return b.fraction - a.fraction;
    }
    return a.memberId - b.memberId;
  });

  for (let i = 0; i < byRemainder.length && remainder > 0; i += 1) {
    byRemainder[i].amountCents += 1;
    remainder -= 1;
  }

  return preliminary
    .map(({ memberId, amountCents: cents, shareWeight }) => ({
      memberId,
      amountCents: cents,
      shareWeight,
    }))
    .sort((a, b) => a.memberId - b.memberId);
}

/**
 * Compute per-member balances, shared pool summary, and minimal suggested settlement transfers.
 * Identity guaranteed: sum(member.netBalanceCents) === pool.balanceCents.
 */
export function calculateTripBalances({
  members = [],
  expenses = [],
  splits = [],
  poolTransactions = [],
  settlements = [],
  keyPayerMemberId = null,
}) {
  const memberMap = new Map();
  for (const m of members) {
    memberMap.set(m.id, {
      memberId: m.id,
      displayName: m.display_name ?? m.displayName,
      userId: m.user_id ?? m.userId ?? null,
      accessLevel: m.access_level ?? m.accessLevel ?? 'read',
      directPaidCents: 0,
      poolDepositedCents: 0,
      poolRefundedCents: 0,
      poolNetDepositedCents: 0,
      totalContributedCents: 0,
      totalShareCents: 0,
      settlementsPaidCents: 0,
      settlementsReceivedCents: 0,
      netBalanceCents: 0,
    });
  }

  let poolTotalDepositedCents = 0;
  let poolTotalRefundedCents = 0;
  let poolTotalSpentCents = 0;
  let totalExpenseCents = 0;
  let directExpenseCents = 0;

  for (const exp of expenses) {
    const amount = Number(exp.amount_cents ?? exp.amountCents);
    totalExpenseCents += amount;
    const paidFromPool = Boolean(exp.paid_from_pool ?? exp.paidFromPool);
    if (paidFromPool) {
      poolTotalSpentCents += amount;
    } else {
      directExpenseCents += amount;
      const payerId = exp.paid_by_member_id ?? exp.paidByMemberId;
      const member = memberMap.get(payerId);
      if (member) {
        member.directPaidCents += amount;
      }
    }
  }

  for (const split of splits) {
    const memberId = split.member_id ?? split.memberId;
    const amount = Number(split.amount_cents ?? split.amountCents);
    const member = memberMap.get(memberId);
    if (member) {
      member.totalShareCents += amount;
    }
  }

  for (const tx of poolTransactions) {
    const memberId = tx.member_id ?? tx.memberId;
    const amount = Number(tx.amount_cents ?? tx.amountCents);
    const member = memberMap.get(memberId);
    if (tx.type === 'deposit') {
      poolTotalDepositedCents += amount;
      if (member) member.poolDepositedCents += amount;
    } else if (tx.type === 'refund') {
      poolTotalRefundedCents += amount;
      if (member) member.poolRefundedCents += amount;
    }
  }

  for (const st of settlements) {
    const fromId = st.from_member_id ?? st.fromMemberId;
    const toId = st.to_member_id ?? st.toMemberId;
    const amount = Number(st.amount_cents ?? st.amountCents);
    const fromMember = memberMap.get(fromId);
    const toMember = memberMap.get(toId);
    if (fromMember) fromMember.settlementsPaidCents += amount;
    if (toMember) toMember.settlementsReceivedCents += amount;
  }

  const memberBalances = Array.from(memberMap.values()).map((m) => {
    m.poolNetDepositedCents = m.poolDepositedCents - m.poolRefundedCents;
    m.totalContributedCents = m.directPaidCents + m.poolNetDepositedCents;
    m.netBalanceCents =
      m.directPaidCents +
      m.poolNetDepositedCents -
      m.totalShareCents +
      m.settlementsPaidCents -
      m.settlementsReceivedCents;
    return m;
  });

  const poolNetDepositedCents = poolTotalDepositedCents - poolTotalRefundedCents;
  const poolBalanceCents = poolNetDepositedCents - poolTotalSpentCents;

  const pool = {
    totalDepositedCents: poolTotalDepositedCents,
    totalRefundedCents: poolTotalRefundedCents,
    netDepositedCents: poolNetDepositedCents,
    totalSpentCents: poolTotalSpentCents,
    balanceCents: poolBalanceCents,
    totalExpenseCents,
    directExpenseCents,
  };

  const normalizedKeyPayerId =
    keyPayerMemberId !== null && keyPayerMemberId !== undefined ? Number(keyPayerMemberId) : null;
  const keyPayer =
    normalizedKeyPayerId !== null && memberMap.has(normalizedKeyPayerId)
      ? memberMap.get(normalizedKeyPayerId)
      : null;

  const suggestedTransfers = [];

  if (keyPayer) {
    // Hub-and-spoke routing through keyPayer:
    // 1. Every non-key debtor pays their exact deficit directly to keyPayer.
    const nonKeyDebtors = memberBalances
      .filter((m) => m.memberId !== keyPayer.memberId && m.netBalanceCents < 0)
      .sort((a, b) => a.netBalanceCents - b.netBalanceCents || a.memberId - b.memberId);

    for (const d of nonKeyDebtors) {
      suggestedTransfers.push({
        kind: 'settlement',
        fromType: 'member',
        fromMemberId: d.memberId,
        fromName: d.displayName,
        toType: 'member',
        toMemberId: keyPayer.memberId,
        toName: keyPayer.displayName,
        amountCents: -d.netBalanceCents,
      });
    }

    // 2. Reimburse non-key creditors from remaining positive pool first, then from keyPayer.
    let remainingPool = pool.balanceCents;
    const nonKeyCreditors = memberBalances
      .filter((m) => m.memberId !== keyPayer.memberId && m.netBalanceCents > 0)
      .sort((a, b) => b.netBalanceCents - a.netBalanceCents || a.memberId - b.memberId);

    for (const c of nonKeyCreditors) {
      let owed = c.netBalanceCents;
      if (remainingPool > 0) {
        const poolRefund = Math.min(remainingPool, owed);
        if (poolRefund > 0) {
          suggestedTransfers.push({
            kind: 'pool_refund',
            fromType: 'pool',
            fromMemberId: null,
            fromName: 'Shared Pool',
            toType: 'member',
            toMemberId: c.memberId,
            toName: c.displayName,
            amountCents: poolRefund,
          });
          remainingPool -= poolRefund;
          owed -= poolRefund;
        }
      }
      if (owed > 0) {
        suggestedTransfers.push({
          kind: 'settlement',
          fromType: 'member',
          fromMemberId: keyPayer.memberId,
          fromName: keyPayer.displayName,
          toType: 'member',
          toMemberId: c.memberId,
          toName: c.displayName,
          amountCents: owed,
        });
      }
    }

    // 3. Reconcile remaining pool balance with keyPayer.
    if (remainingPool > 0) {
      suggestedTransfers.push({
        kind: 'pool_refund',
        fromType: 'pool',
        fromMemberId: null,
        fromName: 'Shared Pool',
        toType: 'member',
        toMemberId: keyPayer.memberId,
        toName: keyPayer.displayName,
        amountCents: remainingPool,
      });
    } else if (remainingPool < 0) {
      suggestedTransfers.push({
        kind: 'pool_topup',
        fromType: 'member',
        fromMemberId: keyPayer.memberId,
        fromName: keyPayer.displayName,
        toType: 'pool',
        toMemberId: null,
        toName: 'Shared Pool',
        amountCents: -remainingPool,
      });
    }
  } else {
    // Build greedy min-cash-flow transfer list.
    // Include a virtual POOL node balanced at -pool.balanceCents so the sum of all nodes is 0.
    const debtors = [];
    const creditors = [];

    for (const m of memberBalances) {
      if (m.netBalanceCents < 0) {
        debtors.push({ type: 'member', id: m.memberId, name: m.displayName, amount: -m.netBalanceCents });
      } else if (m.netBalanceCents > 0) {
        creditors.push({ type: 'member', id: m.memberId, name: m.displayName, amount: m.netBalanceCents });
      }
    }

    if (pool.balanceCents > 0) {
      // Pool holds leftover money -> refund from pool to members owed money
      debtors.push({ type: 'pool', id: null, name: 'Shared Pool', amount: pool.balanceCents });
    } else if (pool.balanceCents < 0) {
      // Pool is overdrawn -> members top up into the pool
      creditors.push({ type: 'pool', id: null, name: 'Shared Pool', amount: -pool.balanceCents });
    }

    // Helper to settle the largest pairs greedily, preferring pool-cash matches cleanly
    const sortNodes = (arr) =>
      arr.sort((a, b) => {
        if (b.amount !== a.amount) return b.amount - a.amount;
        if (a.type !== b.type) return a.type === 'pool' ? -1 : 1;
        return (a.id ?? 0) - (b.id ?? 0);
      });

    while (debtors.length > 0 && creditors.length > 0) {
      sortNodes(debtors);
      sortNodes(creditors);

      const debtor = debtors[0];
      const creditor = creditors[0];
      const transferAmount = Math.min(debtor.amount, creditor.amount);

      if (transferAmount > 0) {
        let kind = 'settlement';
        if (debtor.type === 'pool' && creditor.type === 'member') {
          kind = 'pool_refund';
        } else if (debtor.type === 'member' && creditor.type === 'pool') {
          kind = 'pool_topup';
        }
        suggestedTransfers.push({
          kind,
          fromType: debtor.type,
          fromMemberId: debtor.id,
          fromName: debtor.name,
          toType: creditor.type,
          toMemberId: creditor.id,
          toName: creditor.name,
          amountCents: transferAmount,
        });
      }

      debtor.amount -= transferAmount;
      creditor.amount -= transferAmount;
      if (debtor.amount === 0) debtors.shift();
      if (creditor.amount === 0) creditors.shift();
    }
  }

  return {
    pool,
    members: memberBalances,
    suggestedTransfers,
    keyPayerMemberId: keyPayer ? keyPayer.memberId : null,
  };
}

/**
 * Deduplicate and sort currency codes, placing primaryCurrency first when present.
 */
export function sortCurrencies(currencies = [], primaryCurrency = null) {
  const unique = new Set();
  for (const c of currencies) {
    const code = String(c || '').trim().toUpperCase();
    if (code) unique.add(code);
  }
  const primary = primaryCurrency ? String(primaryCurrency).trim().toUpperCase() : null;
  const list = Array.from(unique);
  list.sort((a, b) => {
    if (primary && a === primary && b !== primary) return -1;
    if (primary && b === primary && a !== primary) return 1;
    return a.localeCompare(b);
  });
  return list;
}

/**
 * Compute completely independent per-currency balances, pool summaries, and suggested transfers
 * with zero cross-currency conversion.
 */
export function calculateMultiCurrencyTripBalances({
  members = [],
  expenses = [],
  splits = [],
  poolTransactions = [],
  settlements = [],
  keyPayerMemberId = null,
  defaultCurrency = 'MYR',
}) {
  const normalizeCur = (val) => {
    const s = String(val || '').trim().toUpperCase();
    return s || defaultCurrency;
  };

  const expenseCurrencyById = new Map();
  const observedCurrencies = [];

  const expByCur = new Map();
  for (const exp of expenses) {
    const cur = normalizeCur(exp.currency || exp.original_currency || defaultCurrency);
    expenseCurrencyById.set(exp.id, cur);
    observedCurrencies.push(cur);
    if (!expByCur.has(cur)) expByCur.set(cur, []);
    expByCur.get(cur).push(exp);
  }

  const splitsByCur = new Map();
  for (const s of splits) {
    const expId = s.expense_id ?? s.expenseId;
    const cur = expenseCurrencyById.get(expId) || defaultCurrency;
    if (!splitsByCur.has(cur)) splitsByCur.set(cur, []);
    splitsByCur.get(cur).push(s);
  }

  const poolByCur = new Map();
  for (const tx of poolTransactions) {
    const cur = normalizeCur(tx.currency || defaultCurrency);
    observedCurrencies.push(cur);
    if (!poolByCur.has(cur)) poolByCur.set(cur, []);
    poolByCur.get(cur).push(tx);
  }

  const settleByCur = new Map();
  for (const st of settlements) {
    const cur = normalizeCur(st.currency || defaultCurrency);
    observedCurrencies.push(cur);
    if (!settleByCur.has(cur)) settleByCur.set(cur, []);
    settleByCur.get(cur).push(st);
  }

  const sorted = sortCurrencies(observedCurrencies, defaultCurrency);
  const currencies = sorted.length > 0 ? sorted : [normalizeCur(defaultCurrency)];

  const byCurrency = {};
  const allSuggestedTransfers = [];
  let resolvedKeyPayerId = null;

  for (let i = 0; i < currencies.length; i += 1) {
    const cur = currencies[i];
    const curExpenses = expByCur.get(cur) || [];
    const curSplits = splitsByCur.get(cur) || [];
    const curPoolTxs = poolByCur.get(cur) || [];
    const curSettlements = settleByCur.get(cur) || [];

    const calc = calculateTripBalances({
      members,
      expenses: curExpenses,
      splits: curSplits,
      poolTransactions: curPoolTxs,
      settlements: curSettlements,
      keyPayerMemberId,
    });

    if (i === 0) {
      resolvedKeyPayerId = calc.keyPayerMemberId;
    }

    const taggedTransfers = calc.suggestedTransfers.map((t) => ({ ...t, currency: cur }));
    allSuggestedTransfers.push(...taggedTransfers);

    const hasPoolActivity =
      curPoolTxs.length > 0 ||
      curExpenses.some((e) => Boolean(e.paid_from_pool ?? e.paidFromPool));
    const hasExpenseActivity = curExpenses.length > 0;

    byCurrency[cur] = {
      currency: cur,
      pool: calc.pool,
      members: calc.members,
      suggestedTransfers: taggedTransfers,
      hasPoolActivity,
      hasExpenseActivity,
    };
  }

  const multiMembers = members.map((m) => {
    const memberCurrencies = {};
    for (const cur of currencies) {
      const found = byCurrency[cur].members.find((mb) => mb.memberId === m.id);
      if (found) memberCurrencies[cur] = found;
    }
    return {
      memberId: m.id,
      displayName: m.display_name ?? m.displayName,
      userId: m.user_id ?? m.userId ?? null,
      accessLevel: m.access_level ?? m.accessLevel ?? 'read',
      currencies: memberCurrencies,
    };
  });

  return {
    currencies,
    defaultCurrency: normalizeCur(defaultCurrency),
    keyPayerMemberId: resolvedKeyPayerId,
    byCurrency,
    members: multiMembers,
    suggestedTransfers: allSuggestedTransfers,
  };
}

