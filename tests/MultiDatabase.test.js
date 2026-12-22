const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const MultiDatabase = require('../src/databases/MultiDatabase');


function fakeDatabase (result) {
  return {
    calls: [],
    async disableEmailsForAddress (...args) {
      this.calls.push(args);
      return result;
    },
    async unsubscribeAddress (...args) {
      this.calls.push(args);
      return result;
    }
  };
}

describe('MultiDatabase', function () {
  for (const method of ['disableEmailsForAddress', 'unsubscribeAddress']) {
    describe('#' + method, function () {
      it('should call every database', async function () {
        const databases = [fakeDatabase(false), fakeDatabase(true)];
        await new MultiDatabase(databases)[method]('a@example.com');
        assert.deepEqual(databases.map(db => db.calls.length), [1, 1]);
      });

      it('should return true if any database has the address', async function () {
        const multi = new MultiDatabase([fakeDatabase(false), fakeDatabase(true)]);
        assert.equal(await multi[method]('a@example.com'), true);
      });

      it('should return false if no database has the address', async function () {
        const multi = new MultiDatabase([fakeDatabase(false), fakeDatabase(false)]);
        assert.equal(await multi[method]('a@example.com'), false);
      });
    });
  }

  it('should pass the status and details of a bounce to every database', async function () {
    const databases = [fakeDatabase(false), fakeDatabase(true)];
    const details = { date: new Date('2026-12-01T10:00:00Z'), diagnosticCode: 'smtp; 550' };
    await new MultiDatabase(databases).disableEmailsForAddress(
      'a@example.com', '5.1.1', 'DSN status = 5.1.1', details
    );
    const expected = [['a@example.com', '5.1.1', 'DSN status = 5.1.1', details]];
    assert.deepEqual(databases.map(db => db.calls), [expected, expected]);
  });

  it('should report message events only to databases that take them', async function () {
    const withEvents = fakeDatabase(false);
    withEvents.reportMessageEvent = async (...args) => {
      withEvents.calls.push(args);
      return true;
    };
    const plain = fakeDatabase(true);
    const multi = new MultiDatabase([plain, withEvents]);
    assert.equal(await multi.reportMessageEvent('k3m7q2x7a4b5c6d7', { kind: 'permanent' }), true);
    assert.deepEqual(withEvents.calls, [['k3m7q2x7a4b5c6d7', { kind: 'permanent' }]]);
    assert.deepEqual(plain.calls, []);
    assert.equal(await new MultiDatabase([plain]).reportMessageEvent('x', {}), false);
  });

  it('should pass the mailing number to every database on unsubscribe', async function () {
    const databases = [fakeDatabase(false), fakeDatabase(true)];
    await new MultiDatabase(databases).unsubscribeAddress('a@example.com', 42);
    const expected = [['a@example.com', 42]];
    assert.deepEqual(databases.map(db => db.calls), [expected, expected]);
  });
});
