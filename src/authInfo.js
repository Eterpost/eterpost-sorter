const AUTH_METHODS = ['spf', 'dkim', 'dmarc'];
const RESULTS_HEADERS = ['authentication-results', 'arc-authentication-results'];
const METHOD_RESULT = /\b(spf|dkim|dmarc)\s*=\s*([a-z]+)/gi;
const MENTIONED_METHOD = /\b(spf|dkim|dmarc)\b/gi;

// Значение заголовка без имени, со склеенными строками продолжения
function headerValue (line) {
  return line.replace(/\r?\n[ \t]+/g, ' ').replace(/^[^:]*:\s*/, '').trim();
}

function headerValues (original, key) {
  return (original.headerLines || [])
    .filter(header => header.key === key)
    .map(header => headerValue(header.line));
}

function domainOf (address) {
  const at = address ? address.lastIndexOf('@') : -1;
  return at < 0 ? null : address.slice(at + 1).toLowerCase();
}

// Подписи DKIM копии письма: домен d= и селектор s= каждой
function dkimSignatures (original) {
  return headerValues(original, 'dkim-signature').map(value => {
    const tags = new Map(value.split(';').map(tag => {
      const [name, ...rest] = tag.split('=');
      return [name.trim().toLowerCase(), rest.join('=').replace(/\s+/g, '')];
    }));
    return {
      domain: (tags.get('d') || '').toLowerCase() || null,
      selector: tags.get('s') || null
    };
  });
}

// Адрес конверта из Return-Path копии; пустой (<>) — null
function returnPath (original) {
  const [value] = headerValues(original, 'return-path');
  if (!value) {
    return null;
  }
  const bracketed = value.match(/<([^<>]*)>/);
  return (bracketed ? bracketed[1] : value).trim() || null;
}

// Результаты проверок из самого верхнего (последнего добавленного) заголовка
// Authentication-Results, затем ARC-Authentication-Results; SPF — ещё и из Received-SPF
function checkResults (original) {
  const results = {};
  for (const key of RESULTS_HEADERS) {
    const [value] = headerValues(original, key);
    for (const [, method, result] of (value || '').matchAll(METHOD_RESULT)) {
      const name = method.toLowerCase();
      if (!results[name]) {
        results[name] = result.toLowerCase();
      }
    }
  }
  const [receivedSpf] = headerValues(original, 'received-spf');
  const spf = receivedSpf && receivedSpf.match(/^[a-z]+/i);
  if (!results.spf && spf) {
    results.spf = spf[0].toLowerCase();
  }
  return results;
}

// Механизмы проверки подлинности, названные в тексте отказа
function mentionedMethods (diagnosticCode) {
  const found = new Set(
    [...(diagnosticCode || '').matchAll(MENTIONED_METHOD)].map(match => match[1].toLowerCase())
  );
  return AUTH_METHODS.filter(method => found.has(method));
}

/**
 * Сведения о подлинности письма, на которое пришёл возврат:
 * - dkimSignatures — подписи DKIM копии письма ({ domain, selector });
 * - envelopeFrom — адрес конверта: Return-Path копии, иначе отправитель из DSN
 *   (X-Postfix-Sender);
 * - fromDomain — домен адреса From копии;
 * - results — результаты проверок spf, dkim, dmarc, если сервер добавил их в копию
 *   (Authentication-Results, ARC-Authentication-Results, Received-SPF);
 * - mentioned — механизмы spf, dkim, dmarc, названные в тексте отказа.
 * Сервер получателя свои проверки в возврат обычно не добавляет: прямой отказ
 * по SPF/DMARC виден по mentioned, а копия говорит, как письмо было отправлено.
 * Пустые поля опускаются; ничего не найдено — null.
 */
function extractAuthInfo (original, { diagnosticCode, envelopeSender } = {}) {
  const from = original && original.from && original.from.value && original.from.value[0];
  const results = original ? checkResults(original) : {};
  const auth = {
    dkimSignatures: original ? dkimSignatures(original) : [],
    envelopeFrom: (original && returnPath(original)) || envelopeSender || null,
    fromDomain: domainOf(from && from.address),
    mentioned: mentionedMethods(diagnosticCode),
    results: Object.keys(results).length ? results : null
  };
  const known = Object.entries(auth)
    .filter(([, value]) => value && (!Array.isArray(value) || value.length));
  return known.length ? Object.fromEntries(known) : null;
}

module.exports = { extractAuthInfo };
