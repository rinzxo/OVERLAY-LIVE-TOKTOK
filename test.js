const assert = require('assert');
const { createInitialState, applyAction, toPublicState, createServer } = require('./server');

// 1. Unit tests for state transitions
const state = createInitialState();
assert.strictEqual(state.home.score, 0);
assert.strictEqual(state.remainingMs, 20 * 60 * 1000);

applyAction(state, { type: 'score', side: 'home', delta: 2 });
applyAction(state, { type: 'score', side: 'away', delta: -5 }); // clamps to 0
assert.strictEqual(state.home.score, 2);
assert.strictEqual(state.away.score, 0);

applyAction(state, { type: 'foul', side: 'home', delta: 5 });
assert.strictEqual(state.home.fouls, 5);
applyAction(state, { type: 'reset_fouls' });
assert.strictEqual(state.home.fouls, 0);

applyAction(state, { type: 'team', side: 'home', name: 'garuda fc', color: '#22c55e' });
assert.strictEqual(state.home.name, 'GARUDA FC');
assert.strictEqual(state.home.color, '#22c55e');

applyAction(state, { type: 'swap' });
assert.strictEqual(state.away.name, 'GARUDA FC');
assert.strictEqual(state.away.score, 2);

// Timer start, elapsed calculation, pause, and reset
applyAction(state, { type: 'timer_set', seconds: 60 }, 1000);
applyAction(state, { type: 'timer_toggle' }, 1000);
assert.strictEqual(toPublicState(state, 11000).remainingMs, 50000);
applyAction(state, { type: 'timer_toggle' }, 11000);
assert.strictEqual(state.running, false);
assert.strictEqual(state.remainingMs, 50000);
applyAction(state, { type: 'timer_reset' });
assert.strictEqual(state.remainingMs, 60000);

assert.strictEqual(applyAction(state, { type: 'unknown' }), false);

// 2. HTTP round-trip check
async function runHttpCheck() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const [ctrlRes, ovlRes] = await Promise.all([fetch(`${base}/`), fetch(`${base}/overlay`)]);
    assert.strictEqual(ctrlRes.status, 200);
    assert.strictEqual(ovlRes.status, 200);

    const actRes = await fetch(`${base}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'score', side: 'home', delta: 1 }),
    });
    assert.strictEqual(actRes.status, 200);
    const updated = await actRes.json();
    assert.strictEqual(updated.home.score, 1);

    const stateRes = await fetch(`${base}/state`);
    assert.strictEqual((await stateRes.json()).home.score, 1);
    console.log('ALL TESTS PASSED');
  } finally {
    server.close();
  }
}

runHttpCheck().catch((err) => {
  console.error(err);
  process.exit(1);
});
