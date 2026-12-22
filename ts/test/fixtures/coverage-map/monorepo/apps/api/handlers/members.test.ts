import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { app } from './members.js';

describe('GET /members', () => {
  it('lists members', async () => {
    const res = await request(app).get('/members');
    expect(res.status).toBe(200);
  });
});
