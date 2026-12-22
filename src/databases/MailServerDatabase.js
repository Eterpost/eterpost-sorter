class MailServerDatabase {
  constructor (config, logger) {
    this.logger = logger;
    this.backend = config.backend;
    this.apiKey = config.apiKey;
    this.readonly = config.readonly;
    if (config.readonly) {
      logger.info('Dry run: will not unsubscribe anyone');
    }
  }

  async disableEmailsForAddress (address) {
    this.logger.debug('Disable emails: ' + address);
    if (this.readonly) {
      return true;
    }
    return this._disableEmailsForAddress(address, false);
  }

  // Письмо на адрес из List-Unsubscribe — отписка только от рассылок с этим заголовком
  async unsubscribeAddress (address, mailingId) {
    const suffix = mailingId ? ` (mailing ${mailingId})` : '';
    this.logger.debug('Unsubscribe emails: ' + address + suffix);
    if (this.readonly) {
      return true;
    }
    return this._disableEmailsForAddress(address, true, mailingId);
  }

  // Возврат одиночного письма (POST /messages/:id/events). event: { kind, status,
  // diagnostic, date, auth, signature }. true — письмо отмечено; false — письма нет
  // или подпись не сошлась (возврат больше не нужен); иначе ошибка — письмо
  // обработается заново при следующем запуске
  async reportMessageEvent (id, event) {
    this.logger.debug(`Report message event: ${id} ${event.kind} ${event.status}`);
    if (this.readonly) {
      return true;
    }
    const headers = { 'Content-Type': 'application/json' };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    const response = await fetch(`${this.backend}/messages/${encodeURIComponent(id)}/events`, {
      body: JSON.stringify(event),
      headers,
      method: 'POST'
    });
    if (response.status === 404 || response.status === 403) {
      this.logger.warn(`Message ${id}: mail-server returned ${response.status}: ${
        await response.text()}`);
      return false;
    }
    if (!response.ok) {
      throw new Error(`mail-server returned ${response.status}: ${await response.text()}`);
    }
    return true;
  }

  // Удаляет адрес из рассылок mail-server (POST /mailings/unsubscribe).
  // Ответ: { success: true, data: { removed: <число рассылок> } }
  async _disableEmailsForAddress (address, listUnsubscribe, mailingId) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    const response = await fetch(`${this.backend}/mailings/unsubscribe`, {
      body: JSON.stringify({
        email: address,
        ...(listUnsubscribe ? { listUnsubscribe } : {}),
        ...(mailingId === undefined ? {} : { mailingId })
      }),
      headers,
      method: 'POST'
    });
    if (!response.ok) {
      throw new Error(`mail-server returned ${response.status}: ${await response.text()}`);
    }
    const result = await response.json();
    return Boolean(result.data && result.data.removed);
  }
}

module.exports = MailServerDatabase;
