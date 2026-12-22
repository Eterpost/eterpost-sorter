// Одиночное письмо eterpost-server уходит с адресом конверта
// <user>+msg-<id>-<подпись>@<домен>: возврат приходит на этот адрес.
// id — 16 знаков, подпись — 8 знаков [a-z2-7]; регистр по дороге может
// потеряться (Cyrus приводит адрес к нижнему регистру)
const ENVELOPE_PATTERN = /\+msg-([a-z2-7]{16})-([a-z2-7]{8})@/i;
const MESSAGE_ID_PATTERN = /^[a-z2-7]{16}$/i;

function headerLines (message, key) {
  return (message && message.headerLines || [])
    .filter(header => header.key === key)
    .map(header => header.line.replace(/\r?\n[ \t]+/g, ' '));
}

function refFromLines (lines) {
  for (const line of lines) {
    const match = line.match(ENVELOPE_PATTERN);
    if (match) {
      return { id: match[1].toLowerCase(), signature: match[2].toLowerCase() };
    }
  }
  return null;
}

// Адрес конверта одиночного письма, на который пришло письмо: из To, затем из
// «for <…>» заголовков Received (X-Original-To и Delivered-To при доставке по
// LMTP не появляются)
function envelopeRef (message) {
  return refFromLines(headerLines(message, 'to')) || refFromLines(
    headerLines(message, 'received')
      .map(line => (line.match(/\bfor\s+<?[^\s<>;]+>?/i) || [''])[0])
  );
}

/**
 * Одиночное письмо, на которое пришёл возврат: { id, signature } по адресу
 * конверта (envelopeRef), иначе { id } из заголовка X-Eterpost-Message копии
 * письма (original). Не одиночное письмо — null
 */
function findMessageRef (message, original) {
  const envelope = envelopeRef(message);
  if (envelope) {
    return envelope;
  }
  const [header] = headerLines(original, 'x-eterpost-message');
  const id = header && header.replace(/^[^:]*:\s*/, '').trim();
  return id && MESSAGE_ID_PATTERN.test(id) ? { id: id.toLowerCase() } : null;
}

/**
 * Адресовано ли письмо адресу конверта одиночного письма (To или Received)
 */
function isAddressedToMessage (message) {
  return Boolean(envelopeRef(message));
}

module.exports = { findMessageRef, isAddressedToMessage };
