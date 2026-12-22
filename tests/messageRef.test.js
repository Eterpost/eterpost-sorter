const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { simpleParser } = require('mailparser');

const { findMessageRef, isAddressedToMessage } = require('../src/messageRef');
const FailureInfoParser = require('../src/FailureInfoParser');
const DsnParser = require('../src/DsnParser');
const SpecialHeaderParser = require('../src/SpecialHeaderParser');
const Message = require('../src/Message');
const { createFakeLogger } = require('./testing-utils');


const ID = 'k3m7q2x7a4b5c6d7';

function letter (headers) {
  return simpleParser(headers.join('\r\n') + '\r\n\r\nbody\r\n');
}

async function loadMessage (name) {
  const content = readFileSync(join(__dirname, 'message-examples', name));
  const messageData = await simpleParser(content, { keepDeliveryStatus: true });
  return new Message(messageData, {}, 1, null, content);
}

describe('findMessageRef', function () {
  it('should take the id and signature from the To of the bounce', async function () {
    const message = await letter([`To: SENDER+MSG-${ID.toUpperCase()}-ABCDEFGH@etersoft.ru`]);
    assert.deepEqual(findMessageRef(message), { id: ID, signature: 'abcdefgh' });
    assert.equal(isAddressedToMessage(message), true);
  });

  it('should take them from "for <…>" of Received when To is different', async function () {
    const message = await letter([
      'Received: from mail.etersoft.ru by office.etersoft.ru (Cyrus) with LMTPA',
      `\tfor <sender+msg-${ID}-abcdefgh@office.etersoft.ru>; Tue, 22 Dec 2026 13:05:02 +0300`,
      'To: someone@example.com'
    ]);
    assert.deepEqual(findMessageRef(message), { id: ID, signature: 'abcdefgh' });
  });

  it('should look through all Received after the round trip through amavis', async function () {
    const message = await letter([
      'Received: from mail.etersoft.ru by office.etersoft.ru (Cyrus) with LMTPA',
      '\tfor <sender@etersoft.ru>; Tue, 22 Dec 2026 13:05:03 +0300',
      'Received: from as.office.etersoft.ru by mail.etersoft.ru (Postfix)',
      '\tfor <sender@etersoft.ru>; Tue, 22 Dec 2026 13:05:02 +0300',
      'Received: from mx.example.net by mail.etersoft.ru (Postfix)',
      `\tfor <sender+msg-${ID}-abcdefgh@etersoft.ru>; Tue, 22 Dec 2026 13:05:01 +0300`,
      'To: someone@example.com'
    ]);
    assert.deepEqual(findMessageRef(message), { id: ID, signature: 'abcdefgh' });
  });

  it('should fall back to X-Eterpost-Message of the returned copy', async function () {
    const message = await letter(['To: sender@etersoft.ru']);
    const original = await letter([`X-Eterpost-Message: ${ID}`]);
    assert.deepEqual(findMessageRef(message, original), { id: ID });
    assert.equal(isAddressedToMessage(message), false);
  });

  it('should not take unsubscribe addresses or other letters', async function () {
    const message = await letter(['To: sender+unsubscribe-42@etersoft.ru']);
    assert.equal(findMessageRef(message, await letter(['X-Eterpost-Message: short'])), null);
    assert.equal(findMessageRef(message), null);
  });

  it('should come with the failure info of a bounce of a single message', async function () {
    const logger = createFakeLogger();
    const parser = new FailureInfoParser(new DsnParser(logger), new SpecialHeaderParser(logger));
    const failureInfo = await parser.extractFailureInfo(
      await loadMessage('dsn-single-message.eml')
    );
    assert.deepEqual(failureInfo.messageRef, { id: ID, signature: 'abcdefgh' });
    assert.equal(failureInfo.dsnStatus, '5.7.1');
    assert.equal(failureInfo.recipient, 'no-such-user@yandex.ru');
    assert.deepEqual(
      failureInfo.auth.dkimSignatures, [{ domain: 'eterfund.ru', selector: 'dkim' }]
    );
  });

  it('should leave mailing bounces alone', async function () {
    const logger = createFakeLogger();
    const parser = new FailureInfoParser(new DsnParser(logger), new SpecialHeaderParser(logger));
    const failureInfo = await parser.extractFailureInfo(await loadMessage('standard-dsn.eml'));
    assert.equal(failureInfo.messageRef, null);
  });
});
