const { after, before, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const MailServerDatabase = require('../src/databases/MailServerDatabase');


describe('MailServerDatabase', function () {
  let server;
  let database;
  let databaseWithKey;
  const requests = [];

  before(async function () {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', chunk => {
        body += chunk;
      });
      req.on('end', () => {
        requests.push({
          ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
          body: JSON.parse(body),
          url: req.url
        });
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: true, data: { removed: 1 } }));
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const logger = { debug () {}, info () {} };
    database = new MailServerDatabase({
      backend: `http://127.0.0.1:${server.address().port}`
    }, logger);
    databaseWithKey = new MailServerDatabase({
      apiKey: 'ep_secret',
      backend: `http://127.0.0.1:${server.address().port}`
    }, logger);
  });

  after(function () {
    server.close();
  });

  it('should remove undeliverable addresses from all mailings', async function () {
    requests.length = 0;
    assert.equal(await database.disableEmailsForAddress('a@example.com'), true);
    assert.deepEqual(requests, [
      { body: { email: 'a@example.com' }, url: '/mailings/unsubscribe' }
    ]);
  });

  it('should pass the mailing number when unsubscribing', async function () {
    requests.length = 0;
    assert.equal(await database.unsubscribeAddress('a@example.com', 42), true);
    assert.deepEqual(requests, [{
      body: { email: 'a@example.com', listUnsubscribe: true, mailingId: 42 },
      url: '/mailings/unsubscribe'
    }]);
  });

  it('should unsubscribe only from mailings with List-Unsubscribe', async function () {
    requests.length = 0;
    assert.equal(await database.unsubscribeAddress('a@example.com'), true);
    assert.deepEqual(requests, [{
      body: { email: 'a@example.com', listUnsubscribe: true },
      url: '/mailings/unsubscribe'
    }]);
  });

  it('should pass the API key to mail-server', async function () {
    requests.length = 0;
    await databaseWithKey.disableEmailsForAddress('a@example.com');
    assert.equal(requests[0].authorization, 'Bearer ep_secret');
  });

  describe('#reportMessageEvent', function () {
    let eventServer;
    let eventDatabase;
    let status;
    const events = [];

    before(async function () {
      eventServer = http.createServer((req, res) => {
        let body = '';
        req.on('data', chunk => {
          body += chunk;
        });
        req.on('end', () => {
          events.push({
            authorization: req.headers.authorization, body: JSON.parse(body), url: req.url
          });
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(status === 200 ? { success: true } : { success: false }));
        });
      });
      await new Promise(resolve => eventServer.listen(0, '127.0.0.1', resolve));
      eventDatabase = new MailServerDatabase({
        apiKey: 'ep_secret', backend: `http://127.0.0.1:${eventServer.address().port}`
      }, { debug () {}, info () {}, warn () {} });
    });

    after(function () {
      eventServer.close();
    });

    it('should post the event of the message', async function () {
      events.length = 0;
      status = 200;
      const event = { kind: 'permanent', signature: 'abcdefgh', status: '5.1.1' };
      assert.equal(await eventDatabase.reportMessageEvent('k3m7q2x7a4b5c6d7', event), true);
      assert.deepEqual(events, [{
        authorization: 'Bearer ep_secret', body: event, url: '/messages/k3m7q2x7a4b5c6d7/events'
      }]);
    });

    it('should give up on an unknown message or a wrong signature', async function () {
      for (status of [404, 403]) {
        assert.equal(await eventDatabase.reportMessageEvent('k3m7q2x7a4b5c6d7', {}), false);
      }
    });

    it('should throw on other errors so that the bounce is retried', async function () {
      status = 500;
      await assert.rejects(eventDatabase.reportMessageEvent('k3m7q2x7a4b5c6d7', {}), /500/);
    });
  });
});
