import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';

const backendUrl = process.env.AUTH_INTEGRATION_BACKEND_URL;

describe('POST /registration', () => {
    beforeEach(() => {
        vi.stubEnv('API_BASE_URL', 'http://localhost:3000');
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    it('forwards registration details and confirms receipt', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify({ name: 'Cue User', email: 'cue-user@example.com' }), {
                status: 201,
                headers: { 'Content-Type': 'application/json' },
            }),
        );

        const response = await request(createApp())
            .post('/registration')
            .type('form')
            .send({
                name: 'Cue User',
                email: 'cue-user@example.com',
                password: 'secure-password',
                confirmPassword: 'secure-password',
                safeWordHint: 'first-pet',
                safeWord: 'private-safe-word',
            });

        expect(fetchSpy).toHaveBeenCalledExactlyOnceWith('http://localhost:3000/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Cue User',
                email: 'cue-user@example.com',
                password: 'secure-password',
                safeWordHint: 'first-pet',
                safeWord: 'private-safe-word',
            }),
        });
        expect(response.status).toBe(202);
        expect(response.text).toContain('Your registration details were received.');
        expect(response.text).not.toContain('secure-password');
        expect(response.text).not.toContain('private-safe-word');
    });

    it.skipIf(!backendUrl)('creates a user through the real backend', async () => {
        vi.stubEnv('API_BASE_URL', backendUrl!);
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        const app = createApp();
        const email = `registration-test-${randomUUID()}@example.com`;

        const response = await request(app)
            .post('/registration')
            .type('form')
            .send({
                name: 'Cue User',
                email,
                password: 'secure-password',
                confirmPassword: 'secure-password',
                safeWordHint: 'first-pet',
                safeWord: 'private-safe-word',
            })
            .timeout({ response: 10_000, deadline: 12_000 });

        expect(response.status).toBe(202);
        expect(response.text).toContain('Your registration details were received.');
        expect(response.text).not.toContain('secure-password');
        expect(response.text).not.toContain('private-safe-word');
        expect(fetchSpy).toHaveBeenCalledWith(`${backendUrl}/api/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Cue User', email, password: 'secure-password', safeWordHint: 'first-pet', safeWord: 'private-safe-word' }),
        });
        const backendResponse = await fetchSpy.mock.results[0]!.value;
        expect(backendResponse.status, 'The real backend must create the user').toBe(201);
        expect(await backendResponse.json()).toMatchObject({ name: 'Cue User', email });
        expect(response.status).toBe(202);
        expect(response.text).toContain('Your registration details were received.');
        expect(response.text).not.toContain('secure-password');
        expect(response.text).not.toContain('private-safe-word');
    }, 15_000);

    it('rejects incomplete registration details', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        const app = createApp();

        const response = await request(app)
            .post('/registration')
            .type('form')
            .send({
                name: 'Cue User',
                email: 'not-an-email',
                password: '',
                confirmPassword: '',
            });

        expect(response.status).toBe(400);
        expect(response.text).toContain('Enter a valid email address, for example name@example.com.');
        expect(response.text).toContain('Enter a password.');
        expect(response.text).toContain('Confirm your password.');
        expect(response.text).toContain('Choose a safe word hint.');
        expect(response.text).toContain('Enter a safe word.');
        expect(response.text).not.toContain('Enter your name.');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('asks for a name and email when they are missing', async () => {
        const response = await request(createApp())
            .post('/registration')
            .type('form')
            .send({ name: '  ', email: '' });

        expect(response.status).toBe(400);
        expect(response.text).toContain('Enter your name.');
        expect(response.text).toContain('Enter your email address.');
    });

    it.each([
        ['short-pass', 'Your password must be at least 12 characters long.'],
        ['x'.repeat(129), 'Your password must be no more than 128 characters long.'],
    ])('rejects password %#', async (password, message) => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        const app = createApp();

        const response = await request(app)
            .post('/registration')
            .type('form')
            .send({
                name: 'Cue User',
                email: 'cue-user@example.com',
                password,
                confirmPassword: password,
                safeWordHint: 'first-pet',
                safeWord: 'private-safe-word',
            });

        expect(response.status).toBe(400);
        expect(response.text).toContain(message);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects passwords that do not match', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        const app = createApp();

        const response = await request(app)
            .post('/registration')
            .type('form')
            .send({
                name: 'Cue User',
                email: 'cue-user@example.com',
                password: 'secure-password',
                confirmPassword: 'different-password',
            });

        expect(response.status).toBe(400);
        expect(response.text).toContain('Your passwords do not match.');
        expect(response.text).not.toContain('secure-password');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it.each([
        [{ safeWordHint: undefined, safeWord: 'private-safe-word' }, 'Choose a safe word hint.'],
        [{ safeWordHint: 'unknown-hint', safeWord: 'private-safe-word' }, 'Choose a safe word hint.'],
        [{ safeWordHint: ['first-pet', 'holiday'], safeWord: 'private-safe-word' }, 'Choose a safe word hint.'],
        [{ safeWordHint: 'first-pet', safeWord: undefined }, 'Enter a safe word.'],
        [{ safeWordHint: 'first-pet', safeWord: '   ' }, 'Enter a safe word.'],
    ])('rejects invalid safe word details: %j', async (safeWordDetails, message) => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        const response = await request(createApp())
            .post('/registration')
            .type('form')
            .send({
                name: 'Cue User',
                email: 'cue-user@example.com',
                password: 'secure-password',
                confirmPassword: 'secure-password',
                ...safeWordDetails,
            });

        expect(response.status).toBe(400);
        expect(response.text).toContain(message);
        expect(response.text).not.toContain('private-safe-word');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('tells the user when the email is already registered', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 409 }));

        const response = await request(createApp())
            .post('/registration')
            .type('form')
            .send({
                name: 'Cue User',
                email: 'cue-user@example.com',
                password: 'secure-password',
                confirmPassword: 'secure-password',
                safeWordHint: 'first-pet',
                safeWord: 'private-safe-word',
            });

        expect(response.status).toBe(409);
        expect(response.text).toContain('An account with this email already exists. Try logging in instead.');
        expect(response.text).toContain('value="cue-user@example.com"');
    });

    it.each(['rejected', 'unavailable'])('preserves the hint when the backend is %s', async (failure) => {
        vi.stubEnv('API_BASE_URL', 'http://localhost:4567');
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        if (failure === 'rejected') {
            fetchSpy.mockResolvedValue(new Response(null, { status: 500 }));
        } else {
            fetchSpy.mockRejectedValue(new Error('Connection refused'));
        }

        const response = await request(createApp())
            .post('/registration')
            .type('form')
            .send({
                name: 'Cue User',
                email: 'cue-user@example.com',
                password: 'secure-password',
                confirmPassword: 'secure-password',
                safeWordHint: 'first-pet',
                safeWord: 'private-safe-word',
            });

        expect(response.status).toBe(502);
        expect(response.text).toContain('value="first-pet" selected');
        expect(response.text).not.toContain('private-safe-word');
        expect(response.text).not.toContain('secure-password');
        expect(fetchSpy).toHaveBeenCalledWith('http://localhost:4567/api/register', expect.any(Object));
    });
});

describe('GET /health', () => {
    it('returns a healthy response', async () => {
        const app = createApp();

        const response = await request(app).get('/health');

        expect(response.status).toBe(200);
        expect(response.body.status).toBe('ok');
    });
});

describe('Content-Security-Policy header', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('enforces a same-origin policy by default', async () => {
        vi.stubEnv('CSP_REPORT_ONLY', '');
        const response = await request(createApp()).get('/health');
        const csp = response.headers['content-security-policy'];

        expect(response.headers['content-security-policy-report-only']).toBeUndefined();
        expect(csp).toContain("default-src 'self'");
        expect(csp).toContain("script-src 'self'");
        expect(csp).toContain("script-src-attr 'none'");
        expect(csp).toContain("style-src 'self'");
        expect(csp).toContain("frame-ancestors 'none'");
        expect(csp).not.toContain('unsafe-inline');
    });

    it.each(['/login', '/css/main.css'])('sets the blocking policy on %s', async (path) => {
        vi.stubEnv('CSP_REPORT_ONLY', '');

        const response = await request(createApp()).get(path);

        expect(response.headers['content-security-policy']).toContain("default-src 'self'");
        expect(response.headers['content-security-policy-report-only']).toBeUndefined();
    });

    it('only reports violations when CSP_REPORT_ONLY is true', async () => {
        vi.stubEnv('CSP_REPORT_ONLY', '');
        const enforced = await request(createApp()).get('/health');
        vi.stubEnv('CSP_REPORT_ONLY', 'true');

        const response = await request(createApp()).get('/health');

        expect(response.headers['content-security-policy']).toBeUndefined();
        expect(response.headers['content-security-policy-report-only']).toBe(enforced.headers['content-security-policy']);
    });
});

describe('GET /reset-pass/hint', () => {
    beforeEach(() => {
        vi.stubEnv('API_BASE_URL', 'http://localhost:3000');
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    it('returns the security question for the account email', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify({ safeWordHint: 'first-pet' }), { status: 200 }),
        );

        const response = await request(createApp())
            .get('/reset-pass/hint')
            .query({ email: 'cue-user@example.com' });

        expect(String(fetchSpy.mock.calls[0][0])).toBe(
            'http://localhost:3000/api/safe-word-hint?email=cue-user%40example.com',
        );
        expect(response.status).toBe(200);
        expect(response.text).toContain("What was your first pet&#39;s name?");
    });

    it('rejects an invalid email without calling the backend', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');

        const response = await request(createApp()).get('/reset-pass/hint').query({ email: 'nope' });

        expect(response.status).toBe(400);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects an overlong email without calling the backend', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');

        const response = await request(createApp())
            .get('/reset-pass/hint')
            .query({ email: `${'a'.repeat(250)}@example.com` });

        expect(response.status).toBe(400);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('returns 404 when the backend has no hint for the email', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));

        const response = await request(createApp())
            .get('/reset-pass/hint')
            .query({ email: 'missing@example.com' });

        expect(response.status).toBe(404);
        expect(response.text).toContain('no account linked to that email');
    });

    it('asks for an email when the form is posted without one, ignoring other fields', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');

        const response = await request(createApp())
            .post('/reset-pass/hint')
            .type('form')
            .send({ email: '  ', safeWord: 'secret' });

        expect(response.status).toBe(400);
        expect(response.text).toContain('Enter your email address above to see your hint.');
        expect(response.text).not.toContain('secret');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('reads the email from the posted reset form', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(JSON.stringify({ safeWordHint: 'first-pet' }), { status: 200 }),
        );

        const response = await request(createApp())
            .post('/reset-pass/hint')
            .type('form')
            .send({ email: 'cue-user@example.com' });

        expect(response.text).toContain('value="cue-user@example.com"');
        expect(response.text).toContain("What was your first pet&#39;s name?");
    });
});
