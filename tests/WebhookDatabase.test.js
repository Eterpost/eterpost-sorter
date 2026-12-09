const { after, before, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const WebhookDatabase = require('../src/databases/WebhookDatabase');


describe('WebhookDatabase', function () {
  const logger = { debug () {}, info () {} };
  const requests = [];
  let server;
  let url;
  let reply;

  before(async function () {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', chunk => {
        body += chunk;
      });
      req.on('end', () => {
        requests.push({
          authorization: req.headers.authorization,
          body: JSON.parse(body),
          method: req.method,
          url: req.url
        });
        res.statusCode = reply.status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}/api/integrations/mail-bounces`;
  });

  after(function () {
    server.close();
  });

  beforeEach(function () {
    requests.length = 0;
    reply = { body: { marked: true }, status: 200 };
  });

  it('should post the bounce with the key', async function () {
    const database = new WebhookDatabase({ apiKey: 'secret', url }, logger);
    const marked = await database.disableEmailsForAddress(
      'a@example.com', '5.1.1', 'DSN status = 5.1.1, Diagnostic-Code = smtp; 550 User unknown', {
        date: new Date('2026-12-01T10:15:00Z'),
        diagnosticCode: 'smtp; 550 User unknown'
      }
    );
    assert.equal(marked, true);
    assert.deepEqual(requests, [{
      authorization: 'Bearer secret',
      body: {
        address: 'a@example.com',
        date: '2026-12-01T10:15:00.000Z',
        diagnostic: 'smtp; 550 User unknown',
        status: '5.1.1'
      },
      method: 'POST',
      url: '/api/integrations/mail-bounces'
    }]);
  });

  it('should fall back to the full status and skip a missing date', async function () {
    const database = new WebhookDatabase({ url }, logger);
    await database.disableEmailsForAddress('a@example.com', '5.0.0', 'X-Failed-Recipients is set');
    assert.deepEqual(requests[0].body, {
      address: 'a@example.com', diagnostic: 'X-Failed-Recipients is set', status: '5.0.0'
    });
    assert.equal(requests[0].authorization, undefined);
  });

  it('should send the auth details in snake_case', async function () {
    const database = new WebhookDatabase({ url }, logger);
    await database.disableEmailsForAddress('a@example.com', '5.7.1', 'DSN status = 5.7.1', {
      auth: {
        dkimSignatures: [{ domain: 'etersoft.ru', selector: 'mail' }],
        envelopeFrom: 'sender@etersoft.ru',
        fromDomain: 'etersoft.ru',
        mentioned: ['spf'],
        results: { spf: 'fail' }
      }
    });
    assert.deepEqual(requests[0].body.auth, {
      dkim_signatures: [{ domain: 'etersoft.ru', selector: 'mail' }],
      envelope_from: 'sender@etersoft.ru',
      from_domain: 'etersoft.ru',
      mentioned: ['spf'],
      results: { spf: 'fail' }
    });
  });

  it('should return false when the address was not marked', async function () {
    reply.body = { marked: false };
    const database = new WebhookDatabase({ url }, logger);
    assert.equal(await database.disableEmailsForAddress('a@example.com', '4.2.2'), false);
  });

  it('should throw on an error response so that the letter is retried', async function () {
    reply = { body: { detail: 'Неверный ключ' }, status: 401 };
    const database = new WebhookDatabase({ url }, logger);
    await assert.rejects(
      database.disableEmailsForAddress('a@example.com', '5.1.1'), /returned 401/
    );
  });

  it('should not call the webhook in dry run', async function () {
    const database = new WebhookDatabase({ readonly: true, url }, logger);
    assert.equal(await database.disableEmailsForAddress('a@example.com', '5.1.1'), true);
    assert.equal(requests.length, 0);
  });

  it('should ignore unsubscribe letters', async function () {
    const database = new WebhookDatabase({ url }, logger);
    assert.equal(await database.unsubscribeAddress('a@example.com'), false);
    assert.equal(requests.length, 0);
  });

  it('should require url', function () {
    assert.throws(() => new WebhookDatabase({}, logger), /url/);
  });
});
