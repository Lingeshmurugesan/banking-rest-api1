import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from '../src/app.js';

describe('Smoke Tests - Health & Auth', () => {
  it('GET /health - returns 200 OK and service info', async () => {
    const res = await request(app).get('/health');

    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'OK');
    assert.equal(res.body.service, 'Banking REST API');
    assert.ok(res.body.timestamp);
  });

  it('POST /auth/token - generates a valid Bearer token for admin', async () => {
    const res = await request(app)
      .post('/auth/token')
      .send({ role: 'admin' });

    assert.equal(res.status, 200);
    assert.equal(res.body.token_type, 'Bearer');
    assert.equal(res.body.role, 'admin');
    assert.ok(res.body.access_token);
  });
});
