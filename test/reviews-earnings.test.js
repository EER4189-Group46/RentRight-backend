import assert from 'node:assert/strict';

/**
 * End-to-end tests for FR-6.7 (Rate and Review Item) and FR-6.8 (View Earnings).
 * Requires the backend running on http://localhost:5000 with the seeded database.
 * Run: node test/reviews-earnings.test.js
 */
const BASE_URL = 'http://localhost:5000/api';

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

const auth = (token) => ({ Authorization: `Bearer ${token}` });

async function registerRenter(label) {
  const res = await request('/auth/register', {
    method: 'POST',
    body: {
      name: `${label} Tester`,
      email: `renter_${label.toLowerCase()}_${Date.now()}@rentright.lk`,
      password: 'password123',
      role: 'renter',
    },
  });
  assert.equal(res.status, 201);
  return res.data.data;
}

async function runTests() {
  console.log('🧪 Starting Reviews (FR-6.7) & Earnings (FR-6.8) Tests...\n');

  // Setup: provider + item
  const provLogin = await request('/auth/login', {
    method: 'POST',
    body: { email: 'provider_colombo@rentright.lk', password: 'password123' },
  });
  assert.equal(provLogin.status, 200);
  const providerToken = provLogin.data.data.token;
  const providerUser = provLogin.data.data.user;

  const itemsRes = await request('/items');
  const item = itemsRes.data.data.find((i) => i.provider_id === providerUser.id);
  assert.ok(item, 'Provider item not found');
  console.log(`✅ Using item "${item.name}" (ID ${item.id})\n`);

  const renter = await registerRenter('Reviewer');
  const other = await registerRenter('Intruder');

  // Earnings baseline
  const baseEarn = await request('/payments/earnings', { headers: auth(providerToken) });
  assert.equal(baseEarn.status, 200);
  const baseline = baseEarn.data.data;
  assert.ok(Array.isArray(baseline.earnings_by_item));
  assert.ok(baseline.awaiting_completion && typeof baseline.awaiting_completion.amount === 'number');

  // 1. Public reviews endpoint
  console.log('Step 1: Public GET /items/:id/reviews');
  const pub = await request(`/items/${item.id}/reviews`);
  assert.equal(pub.status, 200);
  assert.ok(pub.data.data.summary && Array.isArray(pub.data.data.reviews));
  const initialCount = pub.data.data.summary.review_count;
  console.log('✅ Reviews endpoint is public\n');

  // 2. Not-found item
  const missing = await request('/items/99999999/reviews');
  assert.equal(missing.status, 404);

  // 3. Create rental (pending)
  console.log('Step 2: Renter cannot review a rental that is not completed');
  const reqRes = await request('/rental-requests', {
    method: 'POST',
    headers: auth(renter.token),
    body: { item_id: item.id, start_date: '2026-11-10', end_date: '2026-11-12' },
  });
  assert.equal(reqRes.status, 201);
  const rentalId = reqRes.data.data.id;

  const elig1 = await request(`/items/${item.id}/reviews/eligibility`, { headers: auth(renter.token) });
  assert.equal(elig1.status, 200);
  assert.equal(elig1.data.data.can_review, false);

  const earlyReview = await request(`/items/${item.id}/reviews`, {
    method: 'POST',
    headers: auth(renter.token),
    body: { rental_request_id: rentalId, rating: 5, comment: 'Great item, worked perfectly!' },
  });
  assert.equal(earlyReview.status, 400);
  console.log('✅ Pending rental review rejected\n');

  // 4. Accept + pay -> still not completed
  console.log('Step 3: Paid but in-progress rental is excluded from earnings');
  await request(`/rental-requests/${rentalId}/status`, {
    method: 'PUT', headers: auth(providerToken), body: { status: 'accepted' },
  });
  const pay = await request('/payments', {
    method: 'POST', headers: auth(renter.token), body: { rental_request_id: rentalId },
  });
  assert.equal(pay.status, 201);
  const paidAmount = pay.data.data.amount;

  const midEarn = (await request('/payments/earnings', { headers: auth(providerToken) })).data.data;
  assert.ok(!midEarn.payments.some((p) => p.rental_request_id === rentalId));
  assert.equal(midEarn.total_earnings, baseline.total_earnings);
  assert.ok(midEarn.awaiting_completion.count >= baseline.awaiting_completion.count + 1);
  console.log('✅ Accepted+paid rental shown only under "awaiting completion"\n');

  const acceptedReview = await request(`/items/${item.id}/reviews`, {
    method: 'POST',
    headers: auth(renter.token),
    body: { rental_request_id: rentalId, rating: 5, comment: 'Great item, worked perfectly!' },
  });
  assert.equal(acceptedReview.status, 400);

  // 5. Complete -> included in earnings
  console.log('Step 4: Completed rental is included in earnings');
  await request(`/rental-requests/${rentalId}/status`, {
    method: 'PUT', headers: auth(providerToken), body: { status: 'completed' },
  });
  const endEarn = (await request('/payments/earnings', { headers: auth(providerToken) })).data.data;
  const row = endEarn.payments.find((p) => p.rental_request_id === rentalId);
  assert.ok(row, 'Completed rental missing from earnings');
  assert.equal(row.amount, paidAmount);
  assert.equal(row.rental_days, 3);
  assert.ok(row.completed_at && row.item_name);
  assert.equal(
    Math.round((endEarn.total_earnings - baseline.total_earnings) * 100) / 100,
    paidAmount
  );
  assert.equal(endEarn.completed_rentals_count, baseline.completed_rentals_count + 1);
  assert.ok(endEarn.earnings_by_item.some((e) => e.item_id === item.id));
  console.log(`✅ Earnings increased by Rs. ${paidAmount}\n`);

  // 6. Earnings role protection
  const renterEarn = await request('/payments/earnings', { headers: auth(renter.token) });
  assert.equal(renterEarn.status, 403);
  const anonEarn = await request('/payments/earnings');
  assert.equal(anonEarn.status, 401);
  console.log('✅ Earnings restricted to providers\n');

  // 7. Review authorisation & validation
  console.log('Step 5: Review authorisation & validation');
  const anon = await request(`/items/${item.id}/reviews`, {
    method: 'POST', body: { rental_request_id: rentalId, rating: 5, comment: 'Anonymous review attempt' },
  });
  assert.equal(anon.status, 401);

  const asProvider = await request(`/items/${item.id}/reviews`, {
    method: 'POST', headers: auth(providerToken),
    body: { rental_request_id: rentalId, rating: 5, comment: 'Reviewing my own item!' },
  });
  assert.equal(asProvider.status, 403);

  const intruder = await request(`/items/${item.id}/reviews`, {
    method: 'POST', headers: auth(other.token),
    body: { rental_request_id: rentalId, rating: 1, comment: 'I never rented this item.' },
  });
  assert.equal(intruder.status, 403);

  for (const bad of [
    { rental_request_id: rentalId, rating: 0, comment: 'Valid length comment' },
    { rental_request_id: rentalId, rating: 6, comment: 'Valid length comment' },
    { rental_request_id: rentalId, rating: 4.5, comment: 'Valid length comment' },
    { rental_request_id: rentalId, rating: 4, comment: 'short' },
    { rental_request_id: rentalId, rating: 4, comment: 'x'.repeat(1001) },
    { rating: 4, comment: 'Missing rental id here' },
  ]) {
    const res = await request(`/items/${item.id}/reviews`, {
      method: 'POST', headers: auth(renter.token), body: bad,
    });
    assert.equal(res.status, 400, `Expected 400 for ${JSON.stringify(bad).slice(0, 80)}`);
  }
  console.log('✅ Unauthorised and invalid reviews rejected\n');

  // 8. Valid review
  console.log('Step 6: Renter submits a valid review');
  const elig2 = await request(`/items/${item.id}/reviews/eligibility`, { headers: auth(renter.token) });
  assert.equal(elig2.data.data.can_review, true);
  assert.ok(elig2.data.data.eligible_rentals.some((r) => r.rental_request_id === rentalId));

  const good = await request(`/items/${item.id}/reviews`, {
    method: 'POST', headers: auth(renter.token),
    body: { rental_request_id: rentalId, rating: 4, comment: '  Worked well, clean and on time.  ' },
  });
  assert.equal(good.status, 201);
  assert.equal(good.data.data.rating, 4);
  assert.equal(good.data.data.comment, 'Worked well, clean and on time.');
  console.log('✅ Review saved\n');

  // 9. Duplicate prevention
  const dup = await request(`/items/${item.id}/reviews`, {
    method: 'POST', headers: auth(renter.token),
    body: { rental_request_id: rentalId, rating: 5, comment: 'Trying to review again' },
  });
  assert.equal(dup.status, 409);
  const elig3 = await request(`/items/${item.id}/reviews/eligibility`, { headers: auth(renter.token) });
  assert.equal(elig3.data.data.can_review, false);
  console.log('✅ Duplicate review rejected\n');

  // 10. Displayed on item
  const after = await request(`/items/${item.id}/reviews`);
  assert.equal(after.data.data.summary.review_count, initialCount + 1);
  assert.ok(after.data.data.reviews.some((r) => r.id === good.data.data.id));
  console.log('✅ Review visible on item page\n');

  console.log('🎉 ALL REVIEWS & EARNINGS TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
