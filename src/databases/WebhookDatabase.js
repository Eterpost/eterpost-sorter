// Сообщает о недоставках внешней системе: POST JSON на `url` с ключом в Authorization: Bearer.
// Тело: { address, status, diagnostic, date } — адрес, статус DSN ("5.1.1"), диагностика
// сервера и время возврата (ISO 8601). Ответ — JSON, `marked: true`, если система отметила
// адрес. Любой ответ кроме 2xx — ошибка: письмо остаётся в ящике и обрабатывается заново
// при следующем запуске. Отписки драйвер не передаёт.
class WebhookDatabase {
  constructor (config, logger) {
    if (!config.url) {
      throw new Error('webhook database: "url" is required');
    }
    this.logger = logger;
    this.url = config.url;
    this.apiKey = config.apiKey;
    this.timeout = config.timeout || 30000;
    this.readonly = config.readonly;
    if (config.readonly) {
      logger.info('Dry run: will not report bounces to ' + this.url);
    }
  }

  async disableEmailsForAddress (address, status, fullStatus, details = {}) {
    this.logger.debug(`Report bounce: ${address} ${status || ''}`);
    if (this.readonly) {
      return true;
    }
    const headers = { 'Content-Type': 'application/json' };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    const date = details.date ? new Date(details.date) : null;
    const response = await fetch(this.url, {
      body: JSON.stringify({
        address,
        status,
        ...(details.diagnosticCode || fullStatus ?
          { diagnostic: String(details.diagnosticCode || fullStatus).slice(0, 2000) } :
          {}),
        ...(date && !isNaN(date) ? { date: date.toISOString() } : {})
      }),
      headers,
      method: 'POST',
      signal: AbortSignal.timeout(this.timeout)
    });
    if (!response.ok) {
      throw new Error(`webhook ${this.url} returned ${response.status}: ${await response.text()}`);
    }
    const result = await response.json();
    return Boolean(result && result.marked);
  }

  async unsubscribeAddress () {
    return false;
  }
}

module.exports = WebhookDatabase;
