class MultiDatabase {
  constructor (databases) {
    this.databases = databases;
  }

  async disableEmailsForAddress (address, status, fullStatus, details) {
    let result = false;
    for (const db of this.databases) {
      if (await db.disableEmailsForAddress(address, status, fullStatus, details)) {
        result = true;
      }
    }
    return result;
  }

  // Возврат одиночного письма — только драйверам, которые его принимают (mail-server)
  async reportMessageEvent (id, event) {
    let result = false;
    for (const db of this.databases) {
      if (typeof db.reportMessageEvent === 'function' && await db.reportMessageEvent(id, event)) {
        result = true;
      }
    }
    return result;
  }

  // Как и драйверы, возвращает true, если адрес найден хотя бы в одной базе
  async unsubscribeAddress (address, mailingId) {
    let result = false;
    for (const db of this.databases) {
      if (await db.unsubscribeAddress(address, mailingId)) {
        result = true;
      }
    }
    return result;
  }
}

module.exports = MultiDatabase;
