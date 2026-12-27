import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';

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
      bal.members.reduce((s, m) => s + m.netBalanceCents, 0),
      bal.pool.balanceCents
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

  it('prevents deleting referenced members, allows deleting unreferenced guest, and cascades trip delete cleanly', async () => {
    // Alice is referenced by deposit/expenses -> 409
    assert.equal(
      (await adminClient.request('DELETE', `/api/trips/${tripId}/members/${aliceMemberId}`))
        .status,
      409
    );

    // David guest has zero transactions -> 200
    assert.equal(
      (await adminClient.request('DELETE', `/api/trips/${tripId}/members/${davidGuestMemberId}`))
        .status,
      200
    );

    // Admin deletes trip -> removes DB rows & receipt file on disk
    assert.equal((await adminClient.request('DELETE', `/api/trips/${tripId}`)).status, 200);
    assert.equal(fs.existsSync(path.join(uploadDir, receiptFilename)), false);
  });
});
