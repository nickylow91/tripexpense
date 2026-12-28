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

  let sentEmails = [];
  let lastTransportConfig = null;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tripexpense-test-'));
    uploadDir = path.join(tmpDir, 'uploads');
    const created = createApp({
      dataDir: tmpDir,
      uploadDir,
      cookieSecure: 'false',
      transportFactory: (cfg) => {
        lastTransportConfig = cfg;
        return {
          async sendMail(message) {
            sentEmails.push(message);
            return { messageId: `<mock-${sentEmails.length}@tripexpense.test>` };
          },
        };
      },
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

  it('supports trip fixed exchange rates, foreign-currency expenses, recalculation, and all 12 receipt categories', async () => {
    // Reject setting a rate for the trip's base currency (MYR)
    const badRate = await aliceClient.request('PUT', `/api/trips/${tripId}/rates/MYR`, {
      json: { rateToBase: 1 },
    });
    assert.equal(badRate.status, 400);

    // Bob (read-only) cannot configure fixed rates
    assert.equal(
      (await bobClient.request('PUT', `/api/trips/${tripId}/rates/JPY`, { json: { rateToBase: 0.03 } }))
        .status,
      403
    );

    // Alice saves fixed rate 1 JPY = 0.03 MYR
    const setRate = await aliceClient.request('PUT', `/api/trips/${tripId}/rates/JPY`, {
      json: { rateToBase: 0.03, note: 'Agreed group cash rate' },
    });
    assert.equal(setRate.status, 200);

    // Create expense in JPY 5,000.00 using saved fixed rate -> MYR 150.00
    const fxExp = await aliceClient.request('POST', `/api/trips/${tripId}/expenses`, {
      json: {
        title: 'Shinkansen Tickets',
        category: 'flight',
        originalCurrency: 'JPY',
        originalAmountCents: 500000,
        spentAt: '2026-12-26T16:00:00.000Z',
        paidFromPool: false,
        paidByMemberId: aliceMemberId,
        splitType: 'equal',
        splits: [{ memberId: aliceMemberId }, { memberId: bobMemberId }],
      },
    });
    assert.equal(fxExp.status, 201);
    const fxData = (await fxExp.json()).expense;
    assert.equal(fxData.originalCurrency, 'JPY');
    assert.equal(fxData.originalAmountCents, 500000);
    assert.equal(fxData.exchangeRate, 0.03);
    assert.equal(fxData.amountCents, 15000);
    assert.equal(fxData.splits[0].amountCents, 7500);
    assert.equal(fxData.category, 'flight');

    // Save-as-trip-rate directly from an expense in SGD
    const sgdExp = await aliceClient.request('POST', `/api/trips/${tripId}/expenses`, {
      json: {
        title: 'Airport Coffee',
        category: 'drinks',
        originalCurrency: 'SGD',
        originalAmountCents: 1000,
        exchangeRate: 3.3,
        saveAsTripRate: true,
        paidFromPool: false,
        paidByMemberId: aliceMemberId,
        splitType: 'equal',
        splits: [{ memberId: aliceMemberId }, { memberId: bobMemberId }],
      },
    });
    assert.equal(sgdExp.status, 201);
    assert.equal((await sgdExp.json()).expense.amountCents, 3300);

    const ratesList = await (await bobClient.request('GET', `/api/trips/${tripId}/rates`)).json();
    assert.equal(ratesList.rates.length, 2);

    // Update JPY rate to 0.032 with recalculateExisting: true -> 5000 * 0.032 = MYR 160.00
    const recalc = await aliceClient.request('PUT', `/api/trips/${tripId}/rates/JPY`, {
      json: { rateToBase: 0.032, recalculateExisting: true },
    });
    assert.equal(recalc.status, 200);
    assert.equal((await recalc.json()).recalculatedCount, 1);

    const listAfter = await (await bobClient.request('GET', `/api/trips/${tripId}/expenses`)).json();
    const updatedFx = listAfter.expenses.find((e) => e.id === fxData.id);
    assert.equal(updatedFx.amountCents, 16000);
    assert.equal(updatedFx.splits[0].amountCents, 8000);

    // CSV includes Original Currency / Original Amount / Exchange Rate columns
    const csvRes = await bobClient.request('GET', `/api/trips/${tripId}/export.csv`);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Original Currency'));
    assert.ok(csvText.includes('JPY,5000.00,0.032,MYR,160.00'));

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

    // Delete SGD saved rate cleanly
    assert.equal((await aliceClient.request('DELETE', `/api/trips/${tripId}/rates/SGD`)).status, 200);
  });

  it('manages encrypted SMTP settings and sends/accepts web app email invitations', async () => {
    // Non-admin cannot access SMTP settings
    assert.equal((await aliceClient.request('GET', '/api/admin/smtp')).status, 403);

    // Save SMTP config
    const saveSmtp = await adminClient.request('PUT', '/api/admin/smtp', {
      json: {
        enabled: true,
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        username: 'mailer@example.com',
        password: 'SuperSecretSmtpPassword',
        fromName: 'TripExpense Bot',
        fromEmail: 'noreply@example.com',
        appBaseUrl: 'https://trips.example.com',
      },
    });
    assert.equal(saveSmtp.status, 200);
    const smtpPublic = (await saveSmtp.json()).smtp;
    assert.equal(smtpPublic.enabled, true);
    assert.equal(smtpPublic.hasPassword, true);
    assert.equal('password' in smtpPublic, false);
    assert.equal('password_enc' in smtpPublic, false);

    // Password is encrypted at rest in SQLite
    const rawRow = db.prepare('SELECT password_enc FROM smtp_settings WHERE id = 1').get();
    assert.ok(rawRow.password_enc.startsWith('aes256gcm$'));
    assert.equal(rawRow.password_enc.includes('SuperSecretSmtpPassword'), false);

    // Send test email
    sentEmails = [];
    const testMail = await adminClient.request('POST', '/api/admin/smtp/test', {
      json: { to: 'owner@example.com' },
    });
    assert.equal(testMail.status, 200);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, 'owner@example.com');
    assert.equal(lastTransportConfig.auth.pass, 'SuperSecretSmtpPassword');

    // Create & invite new member directly into the trip with email
    const inviteRes = await adminClient.request('POST', `/api/trips/${tripId}/members`, {
      json: {
        createAccount: true,
        username: 'diana',
        displayName: 'Diana Lim',
        email: 'diana@example.com',
        accessLevel: 'write',
        sendInvite: true,
      },
    });
    assert.equal(inviteRes.status, 201);
    const invData = await inviteRes.json();
    assert.equal(invData.inviteSent, true);
    assert.ok(invData.inviteUrl.startsWith('https://trips.example.com/?invite='));
    assert.equal(sentEmails.length, 2);
    assert.ok(sentEmails[1].text.includes('Penang Food Trip'));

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
    const samBefore = beforeBalances.members.find((m) => m.memberId === samMemberId);
    const minaBefore = beforeBalances.members.find((m) => m.memberId === minaMemberId);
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

    // Flow 1: Create user Sam via /api/admin/users replacing Sam Guest + send invite email
    sentEmails = [];
    const createSamRes = await adminClient.request('POST', '/api/admin/users', {
      json: {
        username: 'sam',
        displayName: 'Sam Tan',
        email: 'sam@example.com',
        role: 'user',
        defaultAccess: 'write',
        sendInvite: true,
        guestAssignments: [{ memberId: samMemberId, accessLevel: 'write' }],
      },
    });
    assert.equal(createSamRes.status, 201);
    const samCreated = await createSamRes.json();
    assert.equal(samCreated.assignedTrips.length, 1);
    assert.equal(samCreated.assignedTrips[0].memberId, samMemberId);
    assert.equal(samCreated.inviteSent, true);
    assert.equal(sentEmails.length, 1);
    assert.ok(sentEmails[0].text.includes('Penang Food Trip'));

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
        sendInvite: true,
      },
    });
    assert.equal(createMinaRes.status, 201);
    const minaCreated = await createMinaRes.json();
    assert.equal(minaCreated.replacedGuest, true);
    assert.equal(minaCreated.member.id, minaMemberId);
    assert.equal(minaCreated.member.username, 'mina');
    assert.equal(minaCreated.member.accessLevel, 'read');
    assert.equal(minaCreated.inviteSent, true);
    assert.equal(sentEmails.length, 2);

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
    const samAfter = afterBalances.members.find((m) => m.memberId === samMemberId);
    const minaAfter = afterBalances.members.find((m) => m.memberId === minaMemberId);
    assert.equal(samAfter.netBalanceCents, samBefore.netBalanceCents);
    assert.equal(samAfter.poolNetDepositedCents, samBefore.poolNetDepositedCents);
    assert.equal(samAfter.directPaidCents, samBefore.directPaidCents);
    assert.equal(samAfter.totalShareCents, samBefore.totalShareCents);
    assert.equal(minaAfter.netBalanceCents, minaBefore.netBalanceCents);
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
