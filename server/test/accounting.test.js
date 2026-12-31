import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AccountingError,
  calculateTripBalances,
  computeMultiCurrencySplits,
  computeSplits,
  convertToBaseCents,
  rescaleExactSplits,
} from '../src/services/accounting.js';

describe('computeSplits', () => {
  it('splits equally and distributes remainder cents deterministically', () => {
    const result = computeSplits({
      amountCents: 1000,
      splitType: 'equal',
      splits: [{ memberId: 3 }, { memberId: 1 }, { memberId: 2 }],
    });
    assert.deepEqual(result, [
      { memberId: 1, amountCents: 334, shareWeight: 1 },
      { memberId: 2, amountCents: 333, shareWeight: 1 },
      { memberId: 3, amountCents: 333, shareWeight: 1 },
    ]);
    assert.equal(
      result.reduce((s, x) => s + x.amountCents, 0),
      1000
    );
  });

  it('validates exact splits must sum to total', () => {
    const ok = computeSplits({
      amountCents: 2500,
      splitType: 'exact',
      splits: [
        { memberId: 1, amountCents: 1500 },
        { memberId: 2, amountCents: 1000 },
      ],
    });
    assert.equal(
      ok.reduce((s, x) => s + x.amountCents, 0),
      2500
    );

    assert.throws(
      () =>
        computeSplits({
          amountCents: 2500,
          splitType: 'exact',
          splits: [
            { memberId: 1, amountCents: 1400 },
            { memberId: 2, amountCents: 1000 },
          ],
        }),
      AccountingError
    );
  });

  it('splits by weighted shares with largest fractional remainder', () => {
    const result = computeSplits({
      amountCents: 100,
      splitType: 'shares',
      splits: [
        { memberId: 1, shareWeight: 1 },
        { memberId: 2, shareWeight: 2 },
        { memberId: 3, shareWeight: 1 },
      ],
    });
    assert.deepEqual(result, [
      { memberId: 1, amountCents: 25, shareWeight: 1 },
      { memberId: 2, amountCents: 50, shareWeight: 2 },
      { memberId: 3, amountCents: 25, shareWeight: 1 },
    ]);

    const odd = computeSplits({
      amountCents: 100,
      splitType: 'shares',
      splits: [
        { memberId: 1, shareWeight: 1 },
        { memberId: 2, shareWeight: 1 },
        { memberId: 3, shareWeight: 1 },
      ],
    });
    assert.equal(
      odd.reduce((s, x) => s + x.amountCents, 0),
      100
    );
    assert.equal(odd[0].amountCents, 34);
  });

  it('rejects duplicate members and invalid amounts', () => {
    assert.throws(
      () =>
        computeSplits({
          amountCents: 0,
          splitType: 'equal',
          splits: [{ memberId: 1 }],
        }),
      AccountingError
    );
    assert.throws(
      () =>
        computeSplits({
          amountCents: 500,
          splitType: 'equal',
          splits: [{ memberId: 1 }, { memberId: 1 }],
        }),
      AccountingError
    );
  });
});

describe('calculateTripBalances', () => {
  const members = [
    { id: 1, display_name: 'Alice', user_id: 1, access_level: 'write' },
    { id: 2, display_name: 'Bob', user_id: 2, access_level: 'read' },
    { id: 3, display_name: 'Charlie', user_id: 3, access_level: 'write' },
  ];

  it('handles member-only expenses and direct settlements', () => {
    const expenses = [
      { id: 1, amount_cents: 9000, paid_from_pool: 0, paid_by_member_id: 1 },
    ];
    const splits = [
      { expense_id: 1, member_id: 1, amount_cents: 3000 },
      { expense_id: 1, member_id: 2, amount_cents: 3000 },
      { expense_id: 1, member_id: 3, amount_cents: 3000 },
    ];

    const calc = calculateTripBalances({ members, expenses, splits });
    assert.equal(calc.pool.balanceCents, 0);
    const sum = calc.members.reduce((s, m) => s + m.netBalanceCents, 0);
    assert.equal(sum, calc.pool.balanceCents);
    assert.equal(calc.suggestedTransfers.length, 2);

    // Apply suggested settlements
    const settlements = calc.suggestedTransfers.map((t, idx) => ({
      id: idx + 1,
      from_member_id: t.fromMemberId,
      to_member_id: t.toMemberId,
      amount_cents: t.amountCents,
    }));
    const after = calculateTripBalances({ members, expenses, splits, settlements });
    for (const m of after.members) {
      assert.equal(m.netBalanceCents, 0);
    }
    assert.equal(after.suggestedTransfers.length, 0);
  });

  it('handles shared pool deposits, pool expenses, and leftover pool refunds', () => {
    const poolTransactions = [
      { id: 1, member_id: 1, type: 'deposit', amount_cents: 5000 },
      { id: 2, member_id: 2, type: 'deposit', amount_cents: 5000 },
    ];
    const expenses = [
      { id: 1, amount_cents: 6000, paid_from_pool: 1, paid_by_member_id: null },
    ];
    const splits = [
      { expense_id: 1, member_id: 1, amount_cents: 3000 },
      { expense_id: 1, member_id: 2, amount_cents: 3000 },
    ];

    const calc = calculateTripBalances({
      members: members.slice(0, 2),
      expenses,
      splits,
      poolTransactions,
    });

    assert.equal(calc.pool.totalDepositedCents, 10000);
    assert.equal(calc.pool.totalSpentCents, 6000);
    assert.equal(calc.pool.balanceCents, 4000);
    const sum = calc.members.reduce((s, m) => s + m.netBalanceCents, 0);
    assert.equal(sum, calc.pool.balanceCents);
    assert.equal(calc.members[0].netBalanceCents, 2000);
    assert.equal(calc.members[1].netBalanceCents, 2000);
    assert.deepEqual(
      calc.suggestedTransfers.map((t) => ({ kind: t.kind, from: t.fromName, to: t.toName, amount: t.amountCents })),
      [
        { kind: 'pool_refund', from: 'Shared Pool', to: 'Alice', amount: 2000 },
        { kind: 'pool_refund', from: 'Shared Pool', to: 'Bob', amount: 2000 },
      ]
    );

    // Record pool refunds -> everything zeroes out
    const withRefunds = [
      ...poolTransactions,
      { id: 3, member_id: 1, type: 'refund', amount_cents: 2000 },
      { id: 4, member_id: 2, type: 'refund', amount_cents: 2000 },
    ];
    const settled = calculateTripBalances({
      members: members.slice(0, 2),
      expenses,
      splits,
      poolTransactions: withRefunds,
    });
    assert.equal(settled.pool.balanceCents, 0);
    assert.equal(settled.members[0].netBalanceCents, 0);
    assert.equal(settled.members[1].netBalanceCents, 0);
    assert.equal(settled.suggestedTransfers.length, 0);
  });

  it('handles hybrid pool + direct expenses and overdrawn pool top-ups', () => {
    const poolTransactions = [
      { id: 1, member_id: 1, type: 'deposit', amount_cents: 1000 },
    ];
    const expenses = [
      // Pool pays 3000 (overdrawn by 2000)
      { id: 1, amount_cents: 3000, paid_from_pool: 1, paid_by_member_id: null },
      // Bob pays 3000 out of pocket
      { id: 2, amount_cents: 3000, paid_from_pool: 0, paid_by_member_id: 2 },
    ];
    const splits = [
      { expense_id: 1, member_id: 1, amount_cents: 1000 },
      { expense_id: 1, member_id: 2, amount_cents: 1000 },
      { expense_id: 1, member_id: 3, amount_cents: 1000 },
      { expense_id: 2, member_id: 1, amount_cents: 1000 },
      { expense_id: 2, member_id: 2, amount_cents: 1000 },
      { expense_id: 2, member_id: 3, amount_cents: 1000 },
    ];

    const calc = calculateTripBalances({ members, expenses, splits, poolTransactions });
    assert.equal(calc.pool.balanceCents, -2000);
    const sumMembers = calc.members.reduce((s, m) => s + m.netBalanceCents, 0);
    assert.equal(sumMembers, calc.pool.balanceCents);

    // Apply all suggested transfers (top-up pool + direct settlement)
    const nextPool = [...poolTransactions];
    const nextSettlements = [];
    for (const t of calc.suggestedTransfers) {
      if (t.kind === 'pool_topup') {
        nextPool.push({ id: nextPool.length + 1, member_id: t.fromMemberId, type: 'deposit', amount_cents: t.amountCents });
      } else if (t.kind === 'pool_refund') {
        nextPool.push({ id: nextPool.length + 1, member_id: t.toMemberId, type: 'refund', amount_cents: t.amountCents });
      } else {
        nextSettlements.push({
          id: nextSettlements.length + 1,
          from_member_id: t.fromMemberId,
          to_member_id: t.toMemberId,
          amount_cents: t.amountCents,
        });
      }
    }
    const zeroed = calculateTripBalances({
      members,
      expenses,
      splits,
      poolTransactions: nextPool,
      settlements: nextSettlements,
    });
    assert.equal(zeroed.pool.balanceCents, 0);
    for (const m of zeroed.members) {
      assert.equal(m.netBalanceCents, 0);
    }
  });

  it('routes all debtor payments through keyPayer when keyPayerMemberId is set', () => {
    // 3 members: Alice (1, Key Payer), Bob (2), Charlie (3)
    // Bob owes 3000, Charlie owes 2000, Alice paid 5000 extra -> pool is 0
    const expenses = [
      { id: 1, amount_cents: 6000, paid_from_pool: 0, paid_by_member_id: 1 },
      { id: 2, amount_cents: 3000, paid_from_pool: 0, paid_by_member_id: 3 },
    ];
    const splits = [
      { expense_id: 1, member_id: 1, amount_cents: 2000 },
      { expense_id: 1, member_id: 2, amount_cents: 2000 },
      { expense_id: 1, member_id: 3, amount_cents: 2000 },
      { expense_id: 2, member_id: 1, amount_cents: 1000 },
      { expense_id: 2, member_id: 2, amount_cents: 1000 },
      { expense_id: 2, member_id: 3, amount_cents: 1000 },
    ];
    // Net: Alice +3000, Bob -3000, Charlie 0
    // Add another expense paid by Charlie so Charlie is a creditor too:
    expenses.push({ id: 3, amount_cents: 3000, paid_from_pool: 0, paid_by_member_id: 3 });
    splits.push(
      { expense_id: 3, member_id: 1, amount_cents: 1000 },
      { expense_id: 3, member_id: 2, amount_cents: 1000 },
      { expense_id: 3, member_id: 3, amount_cents: 1000 }
    );
    // Net: Alice +2000, Bob -4000, Charlie +2000. Key payer = Alice (1).
    const calc = calculateTripBalances({
      members,
      expenses,
      splits,
      keyPayerMemberId: 1,
    });
    assert.equal(calc.keyPayerMemberId, 1);
    assert.deepEqual(
      calc.suggestedTransfers.map((t) => ({
        kind: t.kind,
        from: t.fromName,
        to: t.toName,
        amount: t.amountCents,
      })),
      [
        { kind: 'settlement', from: 'Bob', to: 'Alice', amount: 4000 },
        { kind: 'settlement', from: 'Alice', to: 'Charlie', amount: 2000 },
      ]
    );

    // Apply suggested settlements -> all zero out
    const settled = calculateTripBalances({
      members,
      expenses,
      splits,
      keyPayerMemberId: 1,
      settlements: calc.suggestedTransfers.map((t, i) => ({
        id: i + 1,
        from_member_id: t.fromMemberId,
        to_member_id: t.toMemberId,
        amount_cents: t.amountCents,
      })),
    });
    assert.equal(settled.suggestedTransfers.length, 0);
    for (const m of settled.members) assert.equal(m.netBalanceCents, 0);
  });

  it('reconciles positive and negative shared pool balances with keyPayer', () => {
    // Positive pool: Alice(1) & Bob(2) deposit 5000 each, spend 4000 from pool, Bob owes Charlie(3) 3000 via Alice key payer
    const posPool = [{ id: 1, member_id: 1, type: 'deposit', amount_cents: 6000 }];
    const posExp = [
      { id: 1, amount_cents: 3000, paid_from_pool: 1, paid_by_member_id: null },
      { id: 2, amount_cents: 3000, paid_from_pool: 0, paid_by_member_id: 2 },
    ];
    const posSplits = [
      { expense_id: 1, member_id: 1, amount_cents: 1000 },
      { expense_id: 1, member_id: 2, amount_cents: 1000 },
      { expense_id: 1, member_id: 3, amount_cents: 1000 },
      { expense_id: 2, member_id: 1, amount_cents: 1000 },
      { expense_id: 2, member_id: 2, amount_cents: 1000 },
      { expense_id: 2, member_id: 3, amount_cents: 1000 },
    ];
    // Pool balance = +3000. Net: Alice +4000, Bob +1000, Charlie -2000.
    const posCalc = calculateTripBalances({
      members,
      expenses: posExp,
      splits: posSplits,
      poolTransactions: posPool,
      keyPayerMemberId: 1,
    });
    const nextPoolPos = [...posPool];
    const nextSettlePos = [];
    for (const t of posCalc.suggestedTransfers) {
      if (t.kind === 'pool_refund') {
        nextPoolPos.push({ id: nextPoolPos.length + 1, member_id: t.toMemberId, type: 'refund', amount_cents: t.amountCents });
      } else if (t.kind === 'pool_topup') {
        nextPoolPos.push({ id: nextPoolPos.length + 1, member_id: t.fromMemberId, type: 'deposit', amount_cents: t.amountCents });
      } else {
        nextSettlePos.push({ id: nextSettlePos.length + 1, from_member_id: t.fromMemberId, to_member_id: t.toMemberId, amount_cents: t.amountCents });
      }
    }
    const posZero = calculateTripBalances({
      members,
      expenses: posExp,
      splits: posSplits,
      poolTransactions: nextPoolPos,
      settlements: nextSettlePos,
      keyPayerMemberId: 1,
    });
    assert.equal(posZero.pool.balanceCents, 0);
    for (const m of posZero.members) assert.equal(m.netBalanceCents, 0);

    // Negative pool (overdrawn by 2000) with keyPayer = Bob (2)
    const negPool = [{ id: 1, member_id: 1, type: 'deposit', amount_cents: 1000 }];
    const negCalc = calculateTripBalances({
      members,
      expenses: posExp,
      splits: posSplits,
      poolTransactions: negPool,
      keyPayerMemberId: 2,
    });
    assert.equal(negCalc.keyPayerMemberId, 2);
    const nextPoolNeg = [...negPool];
    const nextSettleNeg = [];
    for (const t of negCalc.suggestedTransfers) {
      if (t.kind === 'pool_refund') {
        nextPoolNeg.push({ id: nextPoolNeg.length + 1, member_id: t.toMemberId, type: 'refund', amount_cents: t.amountCents });
      } else if (t.kind === 'pool_topup') {
        nextPoolNeg.push({ id: nextPoolNeg.length + 1, member_id: t.fromMemberId, type: 'deposit', amount_cents: t.amountCents });
      } else {
        nextSettleNeg.push({ id: nextSettleNeg.length + 1, from_member_id: t.fromMemberId, to_member_id: t.toMemberId, amount_cents: t.amountCents });
      }
    }
    const negZero = calculateTripBalances({
      members,
      expenses: posExp,
      splits: posSplits,
      poolTransactions: nextPoolNeg,
      settlements: nextSettleNeg,
      keyPayerMemberId: 2,
    });
    assert.equal(negZero.pool.balanceCents, 0);
    for (const m of negZero.members) assert.equal(m.netBalanceCents, 0);

    // Unknown keyPayer falls back cleanly to greedy mode with keyPayerMemberId: null
    const fallback = calculateTripBalances({
      members,
      expenses: posExp,
      splits: posSplits,
      poolTransactions: posPool,
      keyPayerMemberId: 999,
    });
    assert.equal(fallback.keyPayerMemberId, null);
  });
});

describe('convertToBaseCents & rescaleExactSplits', () => {
  it('converts foreign currencies to trip base cents accurately', () => {
    // 5000.00 JPY (= 500000 cents) * 0.03 MYR/JPY = 150.00 MYR (15000 cents)
    assert.equal(convertToBaseCents(500000, 0.03), 15000);
    // 100.00 USD * 4.455 = 445.50 MYR
    assert.equal(convertToBaseCents(10000, 4.455), 44550);
    // Rounding to nearest cent
    assert.equal(convertToBaseCents(1000, 0.3333), 333);

    assert.throws(() => convertToBaseCents(0, 4.5), AccountingError);
    assert.throws(() => convertToBaseCents(1000, 0), AccountingError);
    assert.throws(() => convertToBaseCents(1000, -1.2), AccountingError);
    assert.throws(() => convertToBaseCents(1, 0.0001), AccountingError);
  });

  it('rescales exact splits proportionally while keeping zeros at zero', () => {
    const rescaled = rescaleExactSplits(
      [
        { member_id: 1, amount_cents: 1000 },
        { member_id: 2, amount_cents: 0 },
        { member_id: 3, amount_cents: 2000 },
      ],
      6000
    );
    assert.deepEqual(rescaled, [
      { memberId: 1, amountCents: 2000, shareWeight: 1 },
      { memberId: 2, amountCents: 0, shareWeight: 1 },
      { memberId: 3, amountCents: 4000, shareWeight: 1 },
    ]);
    assert.equal(
      rescaled.reduce((s, x) => s + x.amountCents, 0),
      6000
    );
  });
});

describe('computeMultiCurrencySplits', () => {
  it('validates exact splits in original currency and converts proportionally to base cents', () => {
    // Example: Trip in JPY, expense MYR 100.00 (10000 cents) -> JPY 3500.00 (350000 cents)
    const splits = computeMultiCurrencySplits({
      amountCents: 350000,
      originalAmountCents: 10000,
      splitType: 'exact',
      splitCurrency: 'original',
      splits: [
        { memberId: 1, originalAmountCents: 3000 },
        { memberId: 2, originalAmountCents: 7000 },
      ],
    });
    assert.deepEqual(splits, [
      { memberId: 1, amountCents: 105000, originalAmountCents: 3000, shareWeight: 1 },
      { memberId: 2, amountCents: 245000, originalAmountCents: 7000, shareWeight: 1 },
    ]);

    // Tricky 3-way rounding & exact sum equality in both currencies
    const threeWay = computeMultiCurrencySplits({
      amountCents: 1000,
      originalAmountCents: 10000,
      splitType: 'exact',
      splitCurrency: 'original',
      splits: [
        { memberId: 1, originalAmountCents: 3334 },
        { memberId: 2, originalAmountCents: 3333 },
        { memberId: 3, originalAmountCents: 3333 },
      ],
    });
    assert.equal(threeWay.reduce((s, x) => s + x.originalAmountCents, 0), 10000);
    assert.equal(threeWay.reduce((s, x) => s + x.amountCents, 0), 1000);

    // Zero-cent member stays strictly at zero in both currencies
    const withZero = computeMultiCurrencySplits({
      amountCents: 350000,
      originalAmountCents: 10000,
      splitType: 'exact',
      splitCurrency: 'original',
      splits: [
        { memberId: 1, originalAmountCents: 10000 },
        { memberId: 2, originalAmountCents: 0 },
      ],
    });
    assert.deepEqual(withZero, [
      { memberId: 1, amountCents: 350000, originalAmountCents: 10000, shareWeight: 1 },
      { memberId: 2, amountCents: 0, originalAmountCents: 0, shareWeight: 1 },
    ]);
  });

  it('throws AccountingError when original exact splits do not match original total', () => {
    assert.throws(
      () =>
        computeMultiCurrencySplits({
          amountCents: 350000,
          originalAmountCents: 10000,
          splitType: 'exact',
          splitCurrency: 'original',
          splits: [
            { memberId: 1, originalAmountCents: 3000 },
            { memberId: 2, originalAmountCents: 6000 },
          ],
        }),
      AccountingError
    );
  });

  it('supports equal, shares, and legacy base-currency exact splits', () => {
    const eq = computeMultiCurrencySplits({
      amountCents: 1000,
      originalAmountCents: 10000,
      splitType: 'equal',
      splits: [{ memberId: 1 }, { memberId: 2 }, { memberId: 3 }],
    });
    assert.equal(eq.reduce((s, x) => s + x.amountCents, 0), 1000);
    assert.equal(eq.reduce((s, x) => s + x.originalAmountCents, 0), 10000);

    const sh = computeMultiCurrencySplits({
      amountCents: 1000,
      originalAmountCents: 300,
      splitType: 'shares',
      splits: [
        { memberId: 1, shareWeight: 1 },
        { memberId: 2, shareWeight: 2 },
      ],
    });
    assert.equal(sh.reduce((s, x) => s + x.amountCents, 0), 1000);
    assert.equal(sh.reduce((s, x) => s + x.originalAmountCents, 0), 300);

    const baseExact = computeMultiCurrencySplits({
      amountCents: 1000,
      originalAmountCents: 200,
      splitType: 'exact',
      splitCurrency: 'base',
      splits: [
        { memberId: 1, amountCents: 250 },
        { memberId: 2, amountCents: 750 },
      ],
    });
    assert.deepEqual(baseExact, [
      { memberId: 1, amountCents: 250, originalAmountCents: 50, shareWeight: 1 },
      { memberId: 2, amountCents: 750, originalAmountCents: 150, shareWeight: 1 },
    ]);
  });
});
