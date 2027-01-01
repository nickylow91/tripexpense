import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { initDatabase } from '../src/db.js';

// Valid minimal 1x1 transparent PNG
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

class HttpClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = null;
  }

  async request(method, urlPath, { json, formData } = {}) {
    const headers = {};
    if (this.cookie) {
      headers.Cookie = this.cookie;
    }
    let body;
    if (formData) {
      body = formData;
    } else if (json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    }

    const res = await fetch(`${this.baseUrl}${urlPath}`, { method, headers, body });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const pair = setCookie.split(';')[0];
      if (pair.endsWith('=')) {
        this.cookie = null;
      } else {
        this.cookie = pair;
      }
    }
    return res;
  }
}

describe('TripExpense API Integration', () => {
  let tmpDir;
  let server;
  let db;
  let uploadDir;
  let baseUrl;

  let adminClient;
  let aliceClient;
  let bobClient;
  let charlieClient;

  let aliceUser;
  let bobUser;
  let charlieUser;
  let tripId;
  let adminMemberId;
  let aliceMemberId;
  let bobMemberId;
  let davidGuestMemberId;
  let receiptFilename;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tripexpense-test-'));
    uploadDir = path.join(tmpDir, 'uploads');
    const created = createApp({
      dataDir: tmpDir,
      uploadDir,
      cookieSecure: 'false',
    });
    db = created.db;
    server = created.app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    adminClient = new HttpClient(baseUrl);
    aliceClient = new HttpClient(baseUrl);
    bobClient = new HttpClient(baseUrl);
    charlieClient = new HttpClient(baseUrl);
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('requires first-run admin setup and blocks unauthenticated access', async () => {
    const statusRes = await adminClient.request('GET', '/api/auth/status');
    assert.equal(statusRes.status, 200);
    assert.deepEqual(await statusRes.json(), { needsSetup: true, user: null });

    const tripsRes = await adminClient.request('GET', '/api/trips');
    assert.equal(tripsRes.status, 401);

    const setupRes = await adminClient.request('POST', '/api/auth/setup', {
      json: { username: 'admin', displayName: 'Trip Admin', password: 'AdminPassword123!' },
    });
    assert.equal(setupRes.status, 201);
    const setupBody = await setupRes.json();
    assert.equal(setupBody.user.role, 'admin');

    const secondSetup = await adminClient.request('POST', '/api/auth/setup', {
      json: { username: 'hacker', displayName: 'Evil', password: 'Password123!' },
    });
    assert.equal(secondSetup.status, 403);
  });

  it('creates users, validates login & password change', async () => {
    for (const u of [
      { username: 'alice', displayName: 'Alice Tan', password: 'AlicePassword123!', defaultAccess: 'write' },
      { username: 'bob', displayName: 'Bob Lee', password: 'BobPassword123!', defaultAccess: 'read' },
      { username: 'charlie', displayName: 'Charlie Ng', password: 'CharliePassword123!', defaultAccess: 'write' },
    ]) {
      const res = await adminClient.request('POST', '/api/admin/users', { json: u });
      assert.equal(res.status, 201);
      const data = await res.json();
      if (u.username === 'alice') aliceUser = data.user;
      if (u.username === 'bob') bobUser = data.user;
      if (u.username === 'charlie') charlieUser = data.user;
    }

    const badLogin = await aliceClient.request('POST', '/api/auth/login', {
      json: { username: 'alice', password: 'wrong' },
    });
    assert.equal(badLogin.status, 401);

    assert.equal(
      (
        await aliceClient.request('POST', '/api/auth/login', {
          json: { username: 'alice', password: 'AlicePassword123!' },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await bobClient.request('POST', '/api/auth/login', {
          json: { username: 'bob', password: 'BobPassword123!' },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await charlieClient.request('POST', '/api/auth/login', {
          json: { username: 'charlie', password: 'CharliePassword123!' },
        })
      ).status,
      200
    );

    // Bob can change his own password
    assert.equal(
      (
        await bobClient.request('POST', '/api/auth/change-password', {
          json: { currentPassword: 'BobPassword123!', newPassword: 'BobNewPassword456!' },
        })
      ).status,
      200
    );
  });

  it('creates trip with write member, read-only member, and guest', async () => {
    const res = await adminClient.request('POST', '/api/trips', {
      json: {
        name: 'Penang Food Trip',
        description: 'Weekend getaway',
        currency: 'MYR',
        members: [
          { userId: aliceUser.id, accessLevel: 'write' },
          { userId: bobUser.id, accessLevel: 'read' },
          { displayName: 'David (Guest)' },
        ],
      },
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    tripId = body.trip.id;
    assert.equal(body.members.length, 4);
    adminMemberId = body.members.find((m) => m.displayName === 'Trip Admin').id;
    aliceMemberId = body.members.find((m) => m.userId === aliceUser.id).id;
    bobMemberId = body.members.find((m) => m.userId === bobUser.id).id;
    davidGuestMemberId = body.members.find((m) => m.displayName === 'David (Guest)').id;

    // Non-member Charlie cannot see trip
    assert.equal((await charlieClient.request('GET', `/api/trips/${tripId}`)).status, 403);
    assert.equal((await charlieClient.request('GET', '/api/trips')).status, 200);
    const charlieTrips = await (await charlieClient.request('GET', '/api/trips')).json();
    assert.equal(charlieTrips.trips.length, 0);
  });

  it('records pool deposit, pool-paid expense with PNG receipt, and member-paid exact/shares expenses', async () => {
    // Alice (write) deposits MYR 200.00 into Shared Pool
    const depRes = await aliceClient.request('POST', `/api/trips/${tripId}/pool`, {
      json: {
        memberId: aliceMemberId,
        type: 'deposit',
        amountCents: 20000,
        transactedAt: '2026-12-26T09:00:00.000Z',
        note: 'Initial pool cash',
      },
    });
    assert.equal(depRes.status, 201);

    // Reject spoofed SVG upload
    const badForm = new FormData();
    badForm.set('title', 'Bad Receipt');
    badForm.set('category', 'food');
    badForm.set('amountCents', '1000');
    badForm.set('spentAt', '2026-12-26T10:00:00.000Z');
    badForm.set('paidFromPool', 'true');
    badForm.set('splitType', 'equal');
    badForm.set('splits', JSON.stringify([{ memberId: aliceMemberId }, { memberId: bobMemberId }]));
    badForm.set('receipt', new Blob(['<svg onload=alert(1)></svg>'], { type: 'image/svg+xml' }), 'evil.svg');
    const badExp = await aliceClient.request('POST', `/api/trips/${tripId}/expenses`, {
      formData: badForm,
    });
    assert.equal(badExp.status, 400);

    // Valid pool-paid expense with PNG receipt photo
    const form = new FormData();
    form.set('title', 'Char Kway Teow Dinner');
    form.set('category', 'food');
    form.set('amountCents', '10000');
    form.set('spentAt', '2026-12-26T12:30:00.000Z');
    form.set('paidFromPool', 'true');
    form.set('splitType', 'equal');
    form.set('notes', 'Gurney Drive hawker');
    form.set(
      'splits',
      JSON.stringify([{ memberId: aliceMemberId }, { memberId: bobMemberId }])
    );
    form.set('receipt', new Blob([VALID_PNG], { type: 'image/png' }), 'receipt.png');

    const expRes = await aliceClient.request('POST', `/api/trips/${tripId}/expenses`, {
      formData: form,
    });
    assert.equal(expRes.status, 201);
    const expBody = await expRes.json();
    assert.ok(expBody.expense.receiptUrl);
    receiptFilename = expBody.expense.receiptUrl.split('/').pop();
    assert.equal(fs.existsSync(path.join(uploadDir, receiptFilename)), true);

    // Member-paid exact expense by Admin
    const exp2 = await aliceClient.request('POST', `/api/trips/${tripId}/expenses`, {
      json: {
        title: 'Hotel Grab Ride',
        category: 'transport',
        amountCents: 6000,
        spentAt: '2026-12-26T15:00:00.000Z',
        paidFromPool: false,
        paidByMemberId: adminMemberId,
        splitType: 'exact',
        splits: [
          { memberId: aliceMemberId, amountCents: 3000 },
          { memberId: bobMemberId, amountCents: 3000 },
        ],
      },
    });
    assert.equal(exp2.status, 201);
  });

  it('enforces read-only access for Bob and protects receipts', async () => {
    // Bob CAN read everything including receipt photo and CSV export
    assert.equal((await bobClient.request('GET', `/api/trips/${tripId}`)).status, 200);
    assert.equal((await bobClient.request('GET', `/api/trips/${tripId}/expenses`)).status, 200);
    assert.equal((await bobClient.request('GET', `/api/trips/${tripId}/pool`)).status, 200);
    const balRes = await bobClient.request('GET', `/api/trips/${tripId}/balances`);
    assert.equal(balRes.status, 200);
    const bal = await balRes.json();
    assert.equal(bal.pool.balanceCents, 10000);
    assert.equal(
      bal.byCurrency.MYR.members.reduce((s, m) => s + m.netBalanceCents, 0),
      bal.byCurrency.MYR.pool.balanceCents
    );

    const csvRes = await bobClient.request('GET', `/api/trips/${tripId}/export.csv`);
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Char Kway Teow Dinner'));
    assert.ok(csvText.includes('Pool Deposit'));

    // Receipt auth matrix
    const unauthReceipt = await new HttpClient(baseUrl).request(
      'GET',
      `/api/receipts/${receiptFilename}`
    );
    assert.equal(unauthReceipt.status, 401);
    assert.equal(
      (await charlieClient.request('GET', `/api/receipts/${receiptFilename}`)).status,
      403
    );
    const bobReceipt = await bobClient.request('GET', `/api/receipts/${receiptFilename}`);
    assert.equal(bobReceipt.status, 200);
    const bytes = Buffer.from(await bobReceipt.arrayBuffer());
    assert.deepEqual(bytes, VALID_PNG);
    assert.equal((await bobClient.request('GET', '/api/receipts/..%2Ftripexpense.db')).status, 400);

    // Bob CANNOT mutate anything (403 on every write endpoint)
    assert.equal(
      (await bobClient.request('PATCH', `/api/trips/${tripId}`, { json: { name: 'Hacked' } }))
        .status,
      403
    );
    assert.equal(
      (await bobClient.request('DELETE', `/api/trips/${tripId}`)).status,
      403
    );
    assert.equal(
      (
        await bobClient.request('POST', `/api/trips/${tripId}/expenses`, {
          json: {
            title: 'Nope',
            amountCents: 100,
            paidFromPool: true,
            splitType: 'equal',
            splits: [{ memberId: bobMemberId }],
          },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await bobClient.request('POST', `/api/trips/${tripId}/pool`, {
          json: { memberId: bobMemberId, type: 'deposit', amountCents: 100 },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await bobClient.request('POST', `/api/trips/${tripId}/settlements`, {
          json: { fromMemberId: bobMemberId, toMemberId: aliceMemberId, amountCents: 100 },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await bobClient.request('POST', `/api/trips/${tripId}/members`, {
          json: { displayName: 'Intruder' },
        })
      ).status,
      403
    );
  });

  it('removes /rates endpoints, keeps currencies separate in expenses/summary/CSV, and accepts all 12 receipt categories', async () => {
    // Fixed exchange rate endpoints must no longer exist
    assert.equal((await aliceClient.request('GET', `/api/trips/${tripId}/rates`)).status, 404);
    assert.equal(
      (await aliceClient.request('PUT', `/api/trips/${tripId}/rates/JPY`, { json: { rateToBase: 0.03 } }))
        .status,
      404
    );
    assert.equal((await aliceClient.request('DELETE', `/api/trips/${tripId}/rates/JPY`)).status, 404);

    // Create expense in JPY 5,000.00 directly with NO exchange rate needed
    const fxExp = await aliceClient.request('POST', `/api/trips/${tripId}/expenses`, {
      json: {
        title: 'Shinkansen Tickets',
        category: 'flight',
        currency: 'JPY',
        amountCents: 500000,
        spentAt: '2026-12-26T16:00:00.000Z',
        paidFromPool: false,
        paidByMemberId: aliceMemberId,
        splitType: 'equal',
        splits: [{ memberId: aliceMemberId }, { memberId: bobMemberId }],
      },
    });
    assert.equal(fxExp.status, 201);
    const fxData = (await fxExp.json()).expense;
    assert.equal(fxData.currency, 'JPY');
    assert.equal(fxData.amountCents, 500000);
    assert.equal(fxData.splits[0].amountCents, 250000);
    assert.equal(fxData.category, 'flight');

    // Create expense in SGD 10.00 using legacy field aliases for safety
    const sgdExp = await aliceClient.request('POST', `/api/trips/${tripId}/expenses`, {
      json: {
        title: 'Airport Coffee',
        category: 'drinks',
        originalCurrency: 'SGD',
        originalAmountCents: 1000,
        paidFromPool: false,
        paidByMemberId: aliceMemberId,
        splitType: 'equal',
        splits: [{ memberId: aliceMemberId }, { memberId: bobMemberId }],
      },
    });
    assert.equal(sgdExp.status, 201);
    const sgdData = (await sgdExp.json()).expense;
    assert.equal(sgdData.currency, 'SGD');
    assert.equal(sgdData.amountCents, 1000);

    // Trip summary reports MYR, JPY, and SGD separately
    const tripRes = await (await bobClient.request('GET', `/api/trips/${tripId}`)).json();
    assert.deepEqual(tripRes.trip.summary.currencies, ['MYR', 'JPY', 'SGD']);
    assert.equal(tripRes.trip.summary.spendingByCurrency.find((x) => x.currency === 'JPY').totalExpenseCents, 500000);
    assert.equal(tripRes.trip.summary.spendingByCurrency.find((x) => x.currency === 'SGD').totalExpenseCents, 1000);
    assert.equal(tripRes.exchangeRates, undefined);

    // CSV uses clean Currency and Amount columns without conversion columns
    const csvRes = await bobClient.request('GET', `/api/trips/${tripId}/export.csv`);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Currency,Amount,Has Receipt'));
    assert.ok(!csvText.includes('Exchange Rate'));
    assert.ok(csvText.includes('JPY,5000.00'));
    assert.ok(csvText.includes('SGD,10.00'));

    // Verify all 12 categories are accepted
    for (const cat of ['food', 'drinks', 'transport', 'flight', 'accommodation', 'activities', 'tickets', 'groceries', 'shopping', 'fuel', 'health', 'other']) {
      const r = await aliceClient.request('POST', `/api/trips/${tripId}/expenses`, {
        json: {
          title: `Cat ${cat}`,
          category: cat,
          amountCents: 100,
          paidFromPool: false,
          paidByMemberId: aliceMemberId,
          splitType: 'equal',
          splits: [{ memberId: aliceMemberId }],
        },
      });
      assert.equal(r.status, 201);
      assert.equal((await r.json()).expense.category, cat);
    }
  });

  it('removes SMTP endpoints and supports link-only invitations', async () => {
    // SMTP endpoints must no longer exist
    assert.equal((await adminClient.request('GET', '/api/admin/smtp')).status, 404);
    assert.equal((await adminClient.request('PUT', '/api/admin/smtp', { json: {} })).status, 404);
    assert.equal((await adminClient.request('POST', '/api/admin/smtp/test', { json: {} })).status, 404);

    // Create & generate invite link directly in the trip without email or SMTP
    const inviteRes = await adminClient.request('POST', `/api/trips/${tripId}/members`, {
      json: {
        createAccount: true,
        username: 'diana',
        displayName: 'Diana Lim',
        accessLevel: 'write',
        generateInvite: true,
      },
    });
    assert.equal(inviteRes.status, 201);
    const invData = await inviteRes.json();
    assert.ok(invData.inviteUrl.includes('/?invite='));

    const token = new URL(invData.inviteUrl).searchParams.get('invite');
    const dianaClient = new HttpClient(baseUrl);

    // Lookup valid invite
    const lookupRes = await dianaClient.request('GET', `/api/auth/invite/${token}`);
    assert.equal(lookupRes.status, 200);
    const lookupBody = await lookupRes.json();
    assert.equal(lookupBody.invitation.username, 'diana');
    assert.equal(lookupBody.invitation.tripName, 'Penang Food Trip');

    // Accept invite -> sets password & signs in
    const acceptRes = await dianaClient.request('POST', `/api/auth/invite/${token}/accept`, {
      json: { password: 'DianaSecurePassword2026!' },
    });
    assert.equal(acceptRes.status, 200);
    const acceptBody = await acceptRes.json();
    assert.equal(acceptBody.user.username, 'diana');
    assert.equal((await dianaClient.request('GET', `/api/trips/${tripId}`)).status, 200);

    // Reusing invite token fails with 410 Gone
    assert.equal((await dianaClient.request('GET', `/api/auth/invite/${token}`)).status, 410);

    // Admin can also generate a fresh invite link for an existing user without email
    const regenRes = await adminClient.request('POST', `/api/admin/users/${acceptBody.user.id}/invite`, {
      json: {},
    });
    assert.equal(regenRes.status, 200);
    const regenData = await regenRes.json();
    assert.equal(regenData.ok, true);
    assert.ok(regenData.inviteUrl.includes('/?invite='));
  });

  it('assigns and replaces existing trip guest members when creating new users without losing history', async () => {
    // Add two guests to the trip: Sam (with transactions) and Mina (for trip-level replacement)
    const samGuestRes = await adminClient.request('POST', `/api/trips/${tripId}/members`, {
      json: { displayName: 'Sam Guest', email: 'sam@example.com' },
    });
    assert.equal(samGuestRes.status, 201);
    const samMemberId = (await samGuestRes.json()).member.id;

    const minaGuestRes = await adminClient.request('POST', `/api/trips/${tripId}/members`, {
      json: { displayName: 'Mina Guest', email: 'mina@example.com' },
    });
    assert.equal(minaGuestRes.status, 201);
    const minaMemberId = (await minaGuestRes.json()).member.id;

    // Record a pool deposit, direct expense, and split involving Sam Guest
    assert.equal(
      (
        await adminClient.request('POST', `/api/trips/${tripId}/pool`, {
          json: { memberId: samMemberId, type: 'deposit', amountCents: 10000, note: 'Sam pool cash' },
        })
      ).status,
      201
    );
    assert.equal(
      (
        await adminClient.request('POST', `/api/trips/${tripId}/expenses`, {
          json: {
            title: 'Sam Paid Taxi',
            category: 'transport',
            amountCents: 4000,
            paidFromPool: false,
            paidByMemberId: samMemberId,
            splitType: 'equal',
            splits: [{ memberId: samMemberId }, { memberId: minaMemberId }],
          },
        })
      ).status,
      201
    );

    const beforeBalances = await (
      await adminClient.request('GET', `/api/trips/${tripId}/balances`)
    ).json();
    const samBefore = beforeBalances.byCurrency.MYR.members.find((m) => m.memberId === samMemberId);
    const minaBefore = beforeBalances.byCurrency.MYR.members.find((m) => m.memberId === minaMemberId);
    assert.equal(samBefore.poolNetDepositedCents, 10000);
    assert.equal(samBefore.directPaidCents, 4000);
    assert.equal(samBefore.totalShareCents, 2000);
    assert.equal(samBefore.netBalanceCents, 12000);
    assert.equal(minaBefore.totalShareCents, 2000);
    assert.equal(minaBefore.netBalanceCents, -2000);

    const membersBefore = await (
      await adminClient.request('GET', `/api/trips/${tripId}/members`)
    ).json();
    const countBefore = membersBefore.members.length;

    // Non-admin cannot list global guest members
    assert.equal((await aliceClient.request('GET', '/api/admin/guest-members')).status, 403);

    // Admin guest listing includes Sam Guest and Mina Guest
    const guestsList = await (
      await adminClient.request('GET', '/api/admin/guest-members')
    ).json();
    assert.ok(guestsList.guests.some((g) => g.memberId === samMemberId && g.tripId === tripId));
    assert.ok(guestsList.guests.some((g) => g.memberId === minaMemberId && g.tripId === tripId));

    // Rollback guard 1: two guests from the same trip -> 400, user not created
    const dupTripRes = await adminClient.request('POST', '/api/admin/users', {
      json: {
        username: 'shouldnotexist1',
        displayName: 'Nope 1',
        password: 'Password123!',
        guestAssignments: [
          { memberId: samMemberId, accessLevel: 'write' },
          { memberId: minaMemberId, accessLevel: 'read' },
        ],
      },
    });
    assert.equal(dupTripRes.status, 400);
    assert.equal(
      db.prepare('SELECT id FROM users WHERE username = ?').get('shouldnotexist1'),
      undefined
    );

    // Rollback guard 2: already-linked member -> 409, user not created
    const linkedRes = await adminClient.request('POST', '/api/admin/users', {
      json: {
        username: 'shouldnotexist2',
        displayName: 'Nope 2',
        password: 'Password123!',
        guestAssignments: [{ memberId: aliceMemberId, accessLevel: 'write' }],
      },
    });
    assert.equal(linkedRes.status, 409);
    assert.equal(
      db.prepare('SELECT id FROM users WHERE username = ?').get('shouldnotexist2'),
      undefined
    );

    // Flow 1: Create user Sam via /api/admin/users replacing Sam Guest + generate invite link
    const createSamRes = await adminClient.request('POST', '/api/admin/users', {
      json: {
        username: 'sam',
        displayName: 'Sam Tan',
        email: 'sam@example.com',
        role: 'user',
        defaultAccess: 'write',
        generateInvite: true,
        guestAssignments: [{ memberId: samMemberId, accessLevel: 'write' }],
      },
    });
    assert.equal(createSamRes.status, 201);
    const samCreated = await createSamRes.json();
    assert.equal(samCreated.assignedTrips.length, 1);
    assert.equal(samCreated.assignedTrips[0].memberId, samMemberId);
    assert.ok(samCreated.inviteUrl.includes('/?invite='));

    // Sam Guest is gone from unlinked guests list
    const guestsAfterSam = await (
      await adminClient.request('GET', '/api/admin/guest-members')
    ).json();
    assert.equal(
      guestsAfterSam.guests.some((g) => g.memberId === samMemberId),
      false
    );

    // Sam accepts invite, accesses the trip, and keeps exact same memberId & balances
    const samToken = new URL(samCreated.inviteUrl).searchParams.get('invite');
    const samClient = new HttpClient(baseUrl);
    assert.equal(
      (
        await samClient.request('POST', `/api/auth/invite/${samToken}/accept`, {
          json: { password: 'SamSecurePassword2026!' },
        })
      ).status,
      200
    );
    const samTrips = await (await samClient.request('GET', '/api/trips')).json();
    assert.equal(samTrips.trips.length, 1);
    assert.equal(samTrips.trips[0].id, tripId);
    assert.equal(samTrips.trips[0].myAccessLevel, 'write');

    // Flow 2: Replace Mina Guest directly from trip members endpoint with createAccount: true
    const createMinaRes = await adminClient.request('POST', `/api/trips/${tripId}/members`, {
      json: {
        createAccount: true,
        replaceGuestMemberId: minaMemberId,
        username: 'mina',
        displayName: 'Mina Ong',
        email: 'mina@example.com',
        accessLevel: 'read',
        generateInvite: true,
      },
    });
    assert.equal(createMinaRes.status, 201);
    const minaCreated = await createMinaRes.json();
    assert.equal(minaCreated.replacedGuest, true);
    assert.equal(minaCreated.member.id, minaMemberId);
    assert.equal(minaCreated.member.username, 'mina');
    assert.equal(minaCreated.member.accessLevel, 'read');
    assert.ok(minaCreated.inviteUrl.includes('/?invite='));

    // Member count unchanged and exact historical balances preserved!
    const membersAfter = await (
      await adminClient.request('GET', `/api/trips/${tripId}/members`)
    ).json();
    assert.equal(membersAfter.members.length, countBefore);
    const samMemberRow = membersAfter.members.find((m) => m.id === samMemberId);
    assert.equal(samMemberRow.userId, samCreated.user.id);
    assert.equal(samMemberRow.username, 'sam');
    assert.equal(samMemberRow.accessLevel, 'write');

    const afterBalances = await (
      await adminClient.request('GET', `/api/trips/${tripId}/balances`)
    ).json();
    const samAfter = afterBalances.byCurrency.MYR.members.find((m) => m.memberId === samMemberId);
    const minaAfter = afterBalances.byCurrency.MYR.members.find((m) => m.memberId === minaMemberId);
    assert.equal(samAfter.netBalanceCents, samBefore.netBalanceCents);
    assert.equal(samAfter.poolNetDepositedCents, samBefore.poolNetDepositedCents);
    assert.equal(samAfter.directPaidCents, samBefore.directPaidCents);
    assert.equal(samAfter.totalShareCents, samBefore.totalShareCents);
    assert.equal(minaAfter.netBalanceCents, minaBefore.netBalanceCents);
  });

  it('sets keyPayerMemberId and routes debtors to pay back the key payer', async () => {
    // Reject non-member key payer
    assert.equal(
      (await aliceClient.request('PATCH', `/api/trips/${tripId}`, { json: { keyPayerMemberId: 999999 } })).status,
      400
    );

    // Read-only user Bob cannot set key payer
    assert.equal(
      (await bobClient.request('PATCH', `/api/trips/${tripId}`, { json: { keyPayerMemberId: aliceMemberId } })).status,
      403
    );

    // Set Alice as key payer
    const patchRes = await aliceClient.request('PATCH', `/api/trips/${tripId}`, {
      json: { keyPayerMemberId: aliceMemberId },
    });
    assert.equal(patchRes.status, 200);
    assert.equal((await patchRes.json()).trip.keyPayerMemberId, aliceMemberId);

    // Verify balances route debtors to Alice
    const bal = await (await bobClient.request('GET', `/api/trips/${tripId}/balances`)).json();
    assert.equal(bal.keyPayerMemberId, aliceMemberId);
    const debtorSettlements = bal.suggestedTransfers.filter(
      (t) => t.kind === 'settlement' && t.fromMemberId !== aliceMemberId
    );
    assert.ok(debtorSettlements.length > 0);
    for (const t of debtorSettlements) {
      assert.equal(t.toMemberId, aliceMemberId);
    }

    // Clear key payer cleanly
    const clearRes = await aliceClient.request('PATCH', `/api/trips/${tripId}`, {
      json: { keyPayerMemberId: null },
    });
    assert.equal(clearRes.status, 200);
    assert.equal((await clearRes.json()).trip.keyPayerMemberId, null);

    // Set key payer to unreferenced David guest, then delete David -> keyPayer clears cleanly
    const setDavid = await adminClient.request('PATCH', `/api/trips/${tripId}`, {
      json: { keyPayerMemberId: davidGuestMemberId },
    });
    assert.equal(setDavid.status, 200);
  });

  it('tracks separate JPY and MYR balances and settlements without mixing currencies', async () => {
    // Pool deposit in JPY (500,000.00) on MYR trip
    const jpyDep = await aliceClient.request('POST', `/api/trips/${tripId}/pool`, {
      json: {
        memberId: aliceMemberId,
        type: 'deposit',
        currency: 'JPY',
        amountCents: 50000000,
        note: 'JPY cash pool',
      },
    });
    assert.equal(jpyDep.status, 201);
    assert.equal((await jpyDep.json()).transaction.currency, 'JPY');

    // Create JPY 1,000,000.00 expense paid by Alice, split 400k / 600k exact
    const jpyExpRes = await aliceClient.request('POST', `/api/trips/${tripId}/expenses`, {
      json: {
        title: 'Tokyo Hotel Block',
        category: 'accommodation',
        currency: 'JPY',
        amountCents: 100000000,
        paidFromPool: false,
        paidByMemberId: aliceMemberId,
        splitType: 'exact',
        splits: [
          { memberId: aliceMemberId, amountCents: 40000000 },
          { memberId: bobMemberId, amountCents: 60000000 },
        ],
      },
    });
    assert.equal(jpyExpRes.status, 201);
    const jpyExp = (await jpyExpRes.json()).expense;
    assert.equal(jpyExp.currency, 'JPY');
    assert.equal(jpyExp.amountCents, 100000000);
    assert.equal(jpyExp.splits.find((s) => s.memberId === bobMemberId).amountCents, 60000000);

    // Filter expenses by currency=JPY
    const filteredJpy = await (
      await bobClient.request('GET', `/api/trips/${tripId}/expenses?currency=JPY`)
    ).json();
    assert.ok(filteredJpy.expenses.length >= 2);
    assert.ok(filteredJpy.expenses.every((e) => e.currency === 'JPY'));

    // Balances separate MYR and JPY independently
    const balBefore = await (await bobClient.request('GET', `/api/trips/${tripId}/balances`)).json();
    assert.ok(balBefore.currencies.includes('MYR'));
    assert.ok(balBefore.currencies.includes('JPY'));
    const jpyBobBefore = balBefore.byCurrency.JPY.members.find((m) => m.memberId === bobMemberId);
    const myrBobBefore = balBefore.byCurrency.MYR.members.find((m) => m.memberId === bobMemberId);
    assert.ok(jpyBobBefore.netBalanceCents < 0);

    // Record a USD settlement to verify non-default settlement currency stays strictly separate
    const settleRes = await aliceClient.request('POST', `/api/trips/${tripId}/settlements`, {
      json: {
        fromMemberId: bobMemberId,
        toMemberId: aliceMemberId,
        currency: 'USD',
        amountCents: 5000,
        note: 'USD test settlement',
      },
    });
    assert.equal(settleRes.status, 201);
    const settleBody = (await settleRes.json()).settlement;
    assert.equal(settleBody.currency, 'USD');

    const balAfter = await (await bobClient.request('GET', `/api/trips/${tripId}/balances`)).json();
    const jpyBobAfter = balAfter.byCurrency.JPY.members.find((m) => m.memberId === bobMemberId);
    const myrBobAfter = balAfter.byCurrency.MYR.members.find((m) => m.memberId === bobMemberId);
    assert.equal(jpyBobAfter.netBalanceCents, jpyBobBefore.netBalanceCents);
    assert.equal(myrBobAfter.netBalanceCents, myrBobBefore.netBalanceCents);
    assert.equal(
      balAfter.byCurrency.USD.members.find((m) => m.memberId === bobMemberId).netBalanceCents,
      5000
    );

    // Delete USD test settlement cleanly
    assert.equal(
      (await aliceClient.request('DELETE', `/api/trips/${tripId}/settlements/${settleBody.id}`)).status,
      200
    );

    // Pool endpoint exposes separate currency summaries
    const poolRes = await (await bobClient.request('GET', `/api/trips/${tripId}/pool`)).json();
    assert.ok(poolRes.currencies.includes('JPY'));
    assert.equal(poolRes.byCurrency.JPY.pool.totalDepositedCents, 50000000);
  });

  it('migrates legacy converted SQLite databases cleanly and idempotently', () => {
    const migDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tripexpense-mig-'));
    const migDbPath = path.join(migDir, 'legacy.db');
    const migUploads = path.join(migDir, 'uploads');

    try {
      const legacy = new DatabaseSync(migDbPath);
      legacy.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE COLLATE NOCASE,
          display_name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          default_access TEXT NOT NULL DEFAULT 'write',
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE trips (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          currency TEXT NOT NULL DEFAULT 'JPY',
          created_by INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE trip_members (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
          user_id INTEGER,
          display_name TEXT NOT NULL,
          access_level TEXT NOT NULL DEFAULT 'read',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE trip_exchange_rates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
          currency TEXT NOT NULL,
          rate_to_base REAL NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          updated_by INTEGER,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(trip_id, currency)
        );
        CREATE TABLE expenses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'other',
          amount_cents INTEGER NOT NULL,
          original_currency TEXT,
          original_amount_cents INTEGER,
          exchange_rate REAL NOT NULL DEFAULT 1.0,
          spent_at TEXT NOT NULL,
          paid_from_pool INTEGER NOT NULL DEFAULT 0,
          paid_by_member_id INTEGER,
          split_type TEXT NOT NULL DEFAULT 'equal',
          notes TEXT NOT NULL DEFAULT '',
          receipt_filename TEXT,
          receipt_mime TEXT,
          created_by INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE expense_splits (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
          member_id INTEGER NOT NULL REFERENCES trip_members(id) ON DELETE RESTRICT,
          amount_cents INTEGER NOT NULL,
          original_amount_cents INTEGER,
          share_weight REAL NOT NULL DEFAULT 1,
          UNIQUE(expense_id, member_id)
        );
        CREATE TABLE pool_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
          member_id INTEGER NOT NULL REFERENCES trip_members(id) ON DELETE RESTRICT,
          type TEXT NOT NULL,
          amount_cents INTEGER NOT NULL,
          transacted_at TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          receipt_filename TEXT,
          receipt_mime TEXT,
          created_by INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE settlements (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
          from_member_id INTEGER NOT NULL,
          to_member_id INTEGER NOT NULL,
          amount_cents INTEGER NOT NULL,
          settled_at TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          created_by INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);
      legacy.exec(`
        INSERT INTO trips (id, name, currency) VALUES (1, 'Legacy Tokyo', 'JPY');
        INSERT INTO trip_members (id, trip_id, display_name) VALUES (1, 1, 'Alice'), (2, 1, 'Bob');
        -- Exact expense with original_amount_cents preserved on splits (MYR 100 -> JPY 3500)
        INSERT INTO expenses (id, trip_id, title, category, amount_cents, original_currency, original_amount_cents, exchange_rate, spent_at, paid_from_pool, paid_by_member_id, split_type)
        VALUES (1, 1, 'MYR Exact', 'shopping', 350000, 'MYR', 10000, 35.0, '2026-12-01T00:00:00.000Z', 0, 1, 'exact');
        INSERT INTO expense_splits (expense_id, member_id, amount_cents, original_amount_cents, share_weight)
        VALUES (1, 1, 105000, 3000, 1), (1, 2, 245000, 7000, 1);

        -- Equal expense with NULL original_amount_cents on splits (MYR 100 -> JPY 3500)
        INSERT INTO expenses (id, trip_id, title, category, amount_cents, original_currency, original_amount_cents, exchange_rate, spent_at, paid_from_pool, paid_by_member_id, split_type)
        VALUES (2, 1, 'MYR Equal', 'food', 350000, 'MYR', 10000, 35.0, '2026-12-01T01:00:00.000Z', 0, 1, 'equal');
        INSERT INTO expense_splits (expense_id, member_id, amount_cents, original_amount_cents, share_weight)
        VALUES (2, 1, 175000, NULL, 1), (2, 2, 175000, NULL, 1);

        -- Shares expense with NULL original_amount_cents (MYR 90 -> JPY 3150, 1:2)
        INSERT INTO expenses (id, trip_id, title, category, amount_cents, original_currency, original_amount_cents, exchange_rate, spent_at, paid_from_pool, paid_by_member_id, split_type)
        VALUES (3, 1, 'MYR Shares', 'transport', 315000, 'MYR', 9000, 35.0, '2026-12-01T02:00:00.000Z', 0, 1, 'shares');
        INSERT INTO expense_splits (expense_id, member_id, amount_cents, original_amount_cents, share_weight)
        VALUES (3, 1, 105000, NULL, 1), (3, 2, 210000, NULL, 2);

        -- Legacy exact expense with NULL original_amount_cents (MYR 100 -> JPY 3500, 20:80)
        INSERT INTO expenses (id, trip_id, title, category, amount_cents, original_currency, original_amount_cents, exchange_rate, spent_at, paid_from_pool, paid_by_member_id, split_type)
        VALUES (4, 1, 'MYR Legacy Exact', 'other', 350000, 'MYR', 10000, 35.0, '2026-12-01T03:00:00.000Z', 0, 1, 'exact');
        INSERT INTO expense_splits (expense_id, member_id, amount_cents, original_amount_cents, share_weight)
        VALUES (4, 1, 70000, NULL, 1), (4, 2, 280000, NULL, 1);

        INSERT INTO pool_transactions (trip_id, member_id, type, amount_cents, transacted_at)
        VALUES (1, 1, 'deposit', 500000, '2026-12-01T00:00:00.000Z');
        INSERT INTO settlements (trip_id, from_member_id, to_member_id, amount_cents, settled_at)
        VALUES (1, 2, 1, 100000, '2026-12-02T00:00:00.000Z');
      `);
      legacy.close();

      // Run initDatabase twice to verify idempotency
      const db1 = initDatabase({ dbPath: migDbPath, uploadDir: migUploads });
      db1.close();
      const db2 = initDatabase({ dbPath: migDbPath, uploadDir: migUploads });

      const exps = db2.prepare('SELECT * FROM expenses ORDER BY id ASC').all();
      assert.equal(exps[0].currency, 'MYR');
      assert.equal(exps[0].amount_cents, 10000);
      assert.equal(exps[0].exchange_rate, 1);
      const s1 = db2.prepare('SELECT * FROM expense_splits WHERE expense_id = 1 ORDER BY member_id').all();
      assert.deepEqual(s1.map((s) => s.amount_cents), [3000, 7000]);

      const s2 = db2.prepare('SELECT * FROM expense_splits WHERE expense_id = 2 ORDER BY member_id').all();
      assert.deepEqual(s2.map((s) => s.amount_cents), [5000, 5000]);

      const s3 = db2.prepare('SELECT * FROM expense_splits WHERE expense_id = 3 ORDER BY member_id').all();
      assert.deepEqual(s3.map((s) => s.amount_cents), [3000, 6000]);

      const s4 = db2.prepare('SELECT * FROM expense_splits WHERE expense_id = 4 ORDER BY member_id').all();
      assert.deepEqual(s4.map((s) => s.amount_cents), [2000, 8000]);

      assert.equal(db2.prepare('SELECT currency FROM pool_transactions').get().currency, 'JPY');
      assert.equal(db2.prepare('SELECT currency FROM settlements').get().currency, 'JPY');
      db2.close();
    } finally {
      fs.rmSync(migDir, { recursive: true, force: true });
    }
  });

  it('prevents deleting referenced members, allows deleting unreferenced guest, and cascades trip delete cleanly', async () => {
    // Alice is referenced by deposit/expenses -> 409
    assert.equal(
      (await adminClient.request('DELETE', `/api/trips/${tripId}/members/${aliceMemberId}`))
        .status,
      409
    );

    // David guest has zero transactions -> 200 (also clears key_payer_member_id)
    assert.equal(
      (await adminClient.request('DELETE', `/api/trips/${tripId}/members/${davidGuestMemberId}`))
        .status,
      200
    );
    const tripAfterDavid = await (await adminClient.request('GET', `/api/trips/${tripId}`)).json();
    assert.equal(tripAfterDavid.trip.keyPayerMemberId, null);

    // Admin deletes trip -> removes DB rows & receipt file on disk
    assert.equal((await adminClient.request('DELETE', `/api/trips/${tripId}`)).status, 200);
    assert.equal(fs.existsSync(path.join(uploadDir, receiptFilename)), false);
  });
});
