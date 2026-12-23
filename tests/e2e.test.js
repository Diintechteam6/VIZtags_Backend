require('dotenv').config();
const http = require('http');
const assert = require('assert');
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const app = require('../src/app');

function request(server, method, path, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: `/api/v1${path}`,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(raw), raw });
          } catch {
            resolve({ status: res.statusCode, body: raw, raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function runTests() {
  await connectDB();
  const server = app.listen(0);
  console.log('Running VIZtags E2E API & Isolation Tests...');

  try {
    // 1. Health check
    const health = await request(server, 'GET', '/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.body.success, true);

    // 2. Auth logins
    const saLogin = await request(server, 'POST', '/auth/login', {
      email: 'superadmin@viztags.com',
      password: 'Password123!',
    });
    assert.strictEqual(saLogin.status, 200);
    const saToken = saLogin.body.accessToken;

    const adminLogin = await request(server, 'POST', '/auth/login', {
      email: 'admin@viztags.com',
      password: 'Password123!',
    });
    assert.strictEqual(adminLogin.status, 200);
    const adminToken = adminLogin.body.accessToken;

    const c1Login = await request(server, 'POST', '/auth/login', {
      email: 'aura@viztags.com',
      password: 'Password123!',
    });
    assert.strictEqual(c1Login.status, 200);
    const c1Token = c1Login.body.accessToken;
    const c1Id = c1Login.body.user.clientId._id;

    const c2Login = await request(server, 'POST', '/auth/login', {
      email: 'urban@viztags.com',
      password: 'Password123!',
    });
    assert.strictEqual(c2Login.status, 200);
    const c2Id = c2Login.body.user.clientId._id;

    // 3. RBAC & Multi-Tenant Isolation
    const crossTenant = await request(server, 'GET', '/products', null, {
      Authorization: `Bearer ${c1Token}`,
      'x-client-id': c2Id,
    });
    assert.strictEqual(crossTenant.status, 403, 'Client 1 must be blocked from Client 2 data');

    const clientCallingSuperAdmin = await request(server, 'GET', '/superadmin/dashboard', null, {
      Authorization: `Bearer ${c1Token}`,
    });
    assert.strictEqual(clientCallingSuperAdmin.status, 403, 'Client must be blocked from Super Admin routes');

    // 4. Super Admin & Admin Dashboards
    const saDash = await request(server, 'GET', '/superadmin/dashboard', null, {
      Authorization: `Bearer ${saToken}`,
    });
    assert.strictEqual(saDash.status, 200);
    assert.ok(saDash.body.stats.totalClients >= 2);

    const adminDash = await request(server, 'GET', '/admin/dashboard', null, {
      Authorization: `Bearer ${adminToken}`,
    });
    assert.strictEqual(adminDash.status, 200);
    assert.ok(adminDash.body.stats.assignedClientsCount >= 2);

    // 5. Category & Product Creation for Client 1
    const c1Headers = { Authorization: `Bearer ${c1Token}` };
    const catRes = await request(server, 'POST', '/categories', { categoryName: 'Bracelets' }, c1Headers);
    assert.strictEqual(catRes.status, 201);

    const prodRes = await request(
      server,
      'POST',
      '/products',
      {
        productName: 'Platinum Tennis Bracelet',
        SKU: `AUR-BRC-${Date.now()}`,
        categoryId: catRes.body.category._id,
        sellingPrice: 1999,
        totalQuantity: 3,
        lowStockThreshold: 2,
      },
      c1Headers
    );
    assert.strictEqual(prodRes.status, 201);
    const productId = prodRes.body.product._id;

    // 6. RFID Tag Generate, Assign, Duplicate Check & Replace
    const genRes = await request(server, 'POST', '/rfid-tags/generate', { count: 2 }, c1Headers);
    assert.strictEqual(genRes.status, 201);
    const epc1 = genRes.body.tags[0].EPC;
    const epc2 = genRes.body.tags[1].EPC;

    const assignRes = await request(server, 'POST', '/rfid-tags/assign', { productId, EPC: epc1 }, c1Headers);
    assert.strictEqual(assignRes.status, 201);
    const tagId = assignRes.body.tag._id;

    const dupRes = await request(server, 'POST', '/rfid-tags/assign', { productId, EPC: epc1 }, c1Headers);
    assert.strictEqual(dupRes.status, 409, 'Duplicate active EPC assignment must be rejected');

    const replaceRes = await request(
      server,
      'PATCH',
      `/rfid-tags/${tagId}/replace`,
      { newEPC: epc2, reason: 'E2E test replacement' },
      c1Headers
    );
    assert.strictEqual(replaceRes.status, 200);
    assert.strictEqual(replaceRes.body.oldTag.status, 'replaced');
    assert.strictEqual(replaceRes.body.newTag.status, 'active');

    // 7. Printing
    const printersRes = await request(server, 'GET', '/printers', null, c1Headers);
    assert.strictEqual(printersRes.status, 200);
    const printerId = printersRes.body.printers[0]._id;

    const printJobRes = await request(
      server,
      'POST',
      '/print-jobs',
      { printerId, productId, EPC: epc2, labelFormat: 'Jewellery-Flag' },
      c1Headers
    );
    assert.strictEqual(printJobRes.status, 201);
    assert.strictEqual(printJobRes.body.printJob.status, 'completed');
    assert.ok(printJobRes.body.printJob.zplCommand.includes(`^RFW,H,1,12,1^FD${epc2}^FS`));

    // 8. Scanning & Duplicate Filtering + Unknown Tag Detection
    const readersRes = await request(server, 'GET', '/readers', null, c1Headers);
    assert.strictEqual(readersRes.status, 200);
    const readerId = readersRes.body.readers[0]._id;

    const sessRes = await request(
      server,
      'POST',
      '/scan-sessions',
      { readerId, sessionType: 'verification' },
      c1Headers
    );
    assert.strictEqual(sessRes.status, 201);
    const sessionId = sessRes.body.session._id;

    const recRes1 = await request(
      server,
      'POST',
      `/scan-sessions/${sessionId}/records`,
      {
        reads: [
          { EPC: epc2, antennaId: 'ANT-1', rssi: -45 },
          { EPC: 'E28099999999999999999999', antennaId: 'ANT-1', rssi: -60 },
        ],
      },
      c1Headers
    );
    assert.strictEqual(recRes1.status, 200);
    assert.strictEqual(recRes1.body.session.uniqueTagsCount, 2);
    assert.strictEqual(recRes1.body.session.unknownTagsCount, 1);

    // Duplicate read within 5000ms window should be filtered
    const recRes2 = await request(
      server,
      'POST',
      `/scan-sessions/${sessionId}/records`,
      { reads: [{ EPC: epc2, antennaId: 'ANT-1', rssi: -44 }] },
      c1Headers
    );
    assert.strictEqual(recRes2.status, 200);
    assert.strictEqual(recRes2.body.filteredDuplicates, 1);

    const completeRes = await request(server, 'POST', `/scan-sessions/${sessionId}/complete`, {}, c1Headers);
    assert.strictEqual(completeRes.status, 200);
    assert.strictEqual(completeRes.body.session.status, 'completed');

    // 9. Inventory Operations & Verification
    const stockInRes = await request(
      server,
      'POST',
      '/inventory/stock-in',
      { productId, quantity: 2, reference: 'E2E-IN' },
      c1Headers
    );
    assert.strictEqual(stockInRes.status, 201);
    assert.strictEqual(stockInRes.body.product.totalQuantity, 5);

    const verifyRes = await request(
      server,
      'POST',
      '/inventory/verification',
      { scanSessionId: sessionId, confirmAdjustments: false },
      c1Headers
    );
    assert.strictEqual(verifyRes.status, 200);
    assert.ok(verifyRes.body.summary.expectedTotal >= 5);
    assert.strictEqual(verifyRes.body.summary.unknownTagsCount, 1);

    // 10. CSV Export
    const csvRes = await request(server, 'GET', '/reports/export?type=products', null, c1Headers);
    assert.strictEqual(csvRes.status, 200);
    assert.ok(csvRes.raw.includes('Product Name,SKU,Category'));

    console.log('ALL E2E TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error('E2E Test Failed:', err);
  process.exit(1);
});
