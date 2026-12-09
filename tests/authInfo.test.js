const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { simpleParser } = require('mailparser');

const { extractAuthInfo } = require('../src/authInfo');
const DsnParser = require('../src/DsnParser');
const Message = require('../src/Message');
const { createFakeLogger } = require('./testing-utils');


async function loadMessage (name) {
  const content = readFileSync(join(__dirname, 'message-examples', name));
  const messageData = await simpleParser(content, { keepDeliveryStatus: true });
  return new Message(messageData, {}, 1, null, content);
}

async function original (name) {
  return (await loadMessage(name)).getAdditionalAttachment();
}

function letter (headers) {
  return simpleParser(headers.join('\r\n') + '\r\n\r\nbody\r\n');
}

describe('extractAuthInfo', function () {
  it('should take the DKIM signature, envelope and From domain of our copy', async function () {
    assert.deepEqual(extractAuthInfo(await original('standard-dsn.eml')), {
      dkimSignatures: [{ domain: 'youngreaders.ru', selector: 'eterdkim' }],
      envelopeFrom: 'noreply@youngreaders.ru',
      fromDomain: 'youngreaders.ru'
    });
  });

  it('should take the check results added by the receiving server', async function () {
    const auth = extractAuthInfo(await original('syndicatru.eml'));
    assert.deepEqual(auth.results, { dkim: 'pass', spf: 'pass' });
    assert.equal(auth.envelopeFrom, 'noreply@azbyka.ru');
    assert.deepEqual(auth.dkimSignatures, [{ domain: 'azbyka.ru', selector: 'smtp' }]);
  });

  it('should use the topmost Authentication-Results and fall back to Received-SPF',
    async function () {
      const auth = extractAuthInfo(await letter([
        'Authentication-Results: mx.example.net; dkim=fail header.d=etersoft.ru;',
        ' dmarc=fail (p=reject) header.from=etersoft.ru',
        'Authentication-Results: relay.example.net; spf=pass smtp.mailfrom=etersoft.ru',
        'Received-SPF: SoftFail (mx.example.net: domain of transitioning sender)',
        'From: Sales <sales@Etersoft.ru>',
        'Return-Path: <>'
      ]));
      assert.deepEqual(auth, {
        fromDomain: 'etersoft.ru',
        results: { dkim: 'fail', dmarc: 'fail', spf: 'softfail' }
      });
    });

  it('should list the auth methods named in the rejection', function () {
    assert.deepEqual(extractAuthInfo(null, {
      diagnosticCode: 'smtp; 550 5.7.26 Unauthenticated email: DMARC policy, SPF fail, spf again'
    }), { mentioned: ['spf', 'dmarc'] });
  });

  it('should take the envelope from the DSN when the copy has no Return-Path',
    async function () {
      const auth = extractAuthInfo(await letter(['From: sales@etersoft.ru']), {
        envelopeSender: 'sender@etersoft.ru'
      });
      assert.equal(auth.envelopeFrom, 'sender@etersoft.ru');
    });

  it('should return null when nothing is known', function () {
    assert.equal(extractAuthInfo(null, {}), null);
  });

  it('should come with the envelope sender of a Postfix DSN', async function () {
    const failureInfo = await new DsnParser(createFakeLogger())
      .extract(await loadMessage('standard-dsn.eml'));
    assert.equal(failureInfo.envelopeSender, 'noreply@youngreaders.ru');
  });
});
