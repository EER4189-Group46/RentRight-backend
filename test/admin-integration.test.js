import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:5000/api';

async function request(endpoint, options = {}) {
  const url = `${BASE_URL}${endpoint}`;
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const res = await fetch(url, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function runTests() {
  console.log('🧪 Starting Admin Panel API integration tests (FR-7.1 to FR-7.9)...\n');

  // 1. Admin login via standard login endpoint
  console.log('Test 1: Admin login via /api/auth/login');
  const adminLogin = await request('/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@rentright.lk',
      password: 'admin123',
    },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.success, true);
  assert.equal(adminLogin.data.data.user.role, 'admin');
  const adminToken = adminLogin.data.data.token;
  assert.ok(adminToken, 'Admin JWT token should be returned');
  console.log('✅ Admin login passed\n');

  // 2. Register a test renter to test user management (FR-7.1, FR-7.2, FR-7.3)
  const testEmail = `test_renter_${Date.now()}@test.com`;
  console.log(`Test 2: Register test renter (${testEmail})`);
  const regRes = await request('/auth/register', {
    method: 'POST',
    body: {
      name: 'Test Renter',
      email: testEmail,
      password: 'password123',
      role: 'renter',
    },
  });
  assert.equal(regRes.status, 201);
  const testUserId = regRes.data.data.user.id;
  const testUserToken = regRes.data.data.token;
  console.log('✅ Test renter registered\n');

  // 3. Non-admin cannot access admin routes
  console.log('Test 3: Non-admin blocked from /api/admin/users');
  const nonAdminRes = await request('/admin/users', {
    headers: { Authorization: `Bearer ${testUserToken}` },
  });
  assert.equal(nonAdminRes.status, 403);
  console.log('✅ Non-admin correctly blocked\n');

  // 4. FR-7.1: Admin can list users
  console.log('Test 4: Admin lists users (FR-7.1)');
  const usersRes = await request(`/admin/users?search=${encodeURIComponent(testEmail)}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(usersRes.status, 200);
  assert.equal(usersRes.data.success, true);
  assert.ok(usersRes.data.data.users.some((u) => u.id === testUserId));
  console.log('✅ Admin user listing passed\n');

  // 5. FR-7.2: User status change without elevated verification is rejected
  console.log('Test 5: Suspend user without elevated verification rejected (FR-7.2)');
  const unverifiedSuspend = await request(`/admin/users/${testUserId}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { status: 'suspended', reason: 'Policy test' },
  });
  assert.equal(unverifiedSuspend.status, 403);
  assert.equal(unverifiedSuspend.data.code, 'ADMIN_VERIFICATION_REQUIRED');
  console.log('✅ Unverified user management action blocked\n');

  // 6. FR-7.2: Verify admin credentials with wrong password fails, right password succeeds
  console.log('Test 6: Verify admin credentials (FR-7.2)');
  const badVerify = await request('/admin/verify-credentials', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { password: 'wrongpassword' },
  });
  assert.equal(badVerify.status, 401);

  const goodVerify = await request('/admin/verify-credentials', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { password: 'admin123' },
  });
  assert.equal(goodVerify.status, 200);
  const adminVerifyToken = goodVerify.data.data.adminVerifyToken;
  assert.ok(adminVerifyToken, 'adminVerifyToken should be returned');
  console.log('✅ Admin credential verification passed\n');

  // 7. FR-7.3: Suspend user with elevated token, verify login & token are blocked
  console.log('Test 7: Suspend user & enforce lockout (FR-7.3)');
  const suspendRes = await request(`/admin/users/${testUserId}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'X-Admin-Verify-Token': adminVerifyToken,
    },
    body: { status: 'suspended', reason: 'Violation of rental policy' },
  });
  assert.equal(suspendRes.status, 200);
  assert.equal(suspendRes.data.data.status, 'suspended');

  const suspendedLogin = await request('/auth/login', {
    method: 'POST',
    body: { email: testEmail, password: 'password123' },
  });
  assert.equal(suspendedLogin.status, 403);

  const suspendedTokenUse = await request('/users/me', {
    headers: { Authorization: `Bearer ${testUserToken}` },
  });
  assert.equal(suspendedTokenUse.status, 403);
  console.log('✅ User suspension and lockout enforced\n');

  // 8. FR-7.1: Reactivate user & verify login works again
  console.log('Test 8: Reactivate user (FR-7.1)');
  const reactivateRes = await request(`/admin/users/${testUserId}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'X-Admin-Verify-Token': adminVerifyToken,
    },
    body: { status: 'active' },
  });
  assert.equal(reactivateRes.status, 200);
  assert.equal(reactivateRes.data.data.status, 'active');

  const reactivatedLogin = await request('/auth/login', {
    method: 'POST',
    body: { email: testEmail, password: 'password123' },
  });
  assert.equal(reactivatedLogin.status, 200);
  console.log('✅ User reactivation passed\n');

  // 9. FR-7.4 & FR-7.5: Revenue report over selectable date range
  console.log('Test 9: Generate Revenue Report (FR-7.4, FR-7.5)');
  const reportRes = await request('/admin/reports/revenue?startDate=2025-01-01&endDate=2027-12-31&groupBy=month', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(reportRes.status, 200);
  assert.ok(reportRes.data.data.summary !== undefined);
  assert.ok(Array.isArray(reportRes.data.data.by_period));
  assert.ok(Array.isArray(reportRes.data.data.by_category));
  console.log('✅ Revenue report generation passed\n');

  // 10. FR-7.6, FR-7.7, FR-7.8: Transactions list & Finance analytics
  console.log('Test 10: View all transactions & Finance analytics (FR-7.6, FR-7.7, FR-7.8)');
  const txRes = await request('/admin/finance/transactions?page=1&limit=10', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(txRes.status, 200);
  assert.ok(Array.isArray(txRes.data.data.transactions));

  const finAnalyticsRes = await request('/admin/finance/analytics', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(finAnalyticsRes.status, 200);
  assert.ok(Array.isArray(finAnalyticsRes.data.data.by_status));
  assert.ok(Array.isArray(finAnalyticsRes.data.data.monthly_trends));
  console.log('✅ Financial records & analytics passed\n');

  // 11. FR-7.9: Platform activity analytics
  console.log('Test 11: Analyze platform records (FR-7.9)');
  const platRes = await request('/admin/platform/analytics', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(platRes.status, 200);
  assert.ok(platRes.data.data.users);
  assert.ok(platRes.data.data.listings);
  assert.ok(platRes.data.data.rental_requests);
  console.log('✅ Platform analytics passed\n');

  console.log('🎉 All Admin Panel integration tests passed!');
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
