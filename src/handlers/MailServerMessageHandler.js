const FailureTypes = require('../FailureTypes');

const DSN_STATUS = /^[245]\.\d{1,3}\.\d{1,3}$/;

// Статус DSN для базы адресов: из возврата, а у нестандартных возвратов (без поля Status,
// dsnStatus = '<unknown>') — по классу ошибки: 5.0.0 постоянная, 4.0.0 временная.
function dsnStatusOf (failureInfo) {
  if (DSN_STATUS.test(failureInfo.dsnStatus || '')) {
    return failureInfo.dsnStatus;
  }
  return failureInfo.status === FailureTypes.INVALID_ADDRESS ? '5.0.0' : '4.0.0';
}


class MailServerMessageHandler {
  constructor (
    userDatabase, statsTracker, failureInfoParser, config
  ) {
    this.userDatabase = userDatabase;
    this.statsTracker = statsTracker;
    this.failureInfoParser = failureInfoParser;
    this.maxTemporaryFailures = config.maxTemporaryFailures;
    this.readonly = config.readonly;
  }

  /**
   * Порядок обработки ответов почтовых серверов:
   * 1. Извлечь информацию о DSN: адрес получателя, статус (тип ошибки)
   * и (опционально) list-id. Пробуем сначала извлечь стандартный DSN, потом
   * пробуем нестандартные заголовки (x-mailer-daemon-error)
   * 2. Если удалось получить list-id, то ищем рассылку по list-id и увеличиваем
   * счётчик ошибок доставки.
   * 3. Изменить статистику для конкретного адреса. Если ошибка постоянная (5.*),
   * то просто выставляется последний статус и его дата. Если же ошибка временная,
   * то дополнительно счётчик временных ошибок увеличивается на 1.
   * 4. Если ошибка постоянная или превышено пороговое значение,
   * то адрес исключается из базы рассылок.
   */
  async processMessage (message) {
    const failureInfo = await this.failureInfoParser.extractFailureInfo(message);
    if (!failureInfo) {
      return {
        reason: 'Failed to parse and extract failure reason',
        skipped: true
      };
    }

    if (failureInfo.messageRef) {
      return this._reportMessageBounce(failureInfo);
    }

    const statsActions = this.readonly ? [] : await this.statsTracker.countFailure(failureInfo);

    if (failureInfo.spam) {
      return {
        performedActions: statsActions,
        reason: `Received mail server reply (DSN) about spam. Info: ${failureInfo.comment
        }. Address: ${failureInfo.recipient}`,
        skipped: false
      };
    }

    return await this._performAction(failureInfo, [...statsActions]);
  }

  // Возврат одиночного письма: событие письма в eterpost-server вместо исключения
  // адреса из рассылок и статистики. В копии письма — одноразовая ссылка,
  // поэтому возврат удаляется из ящика
  async _reportMessageBounce (failureInfo) {
    const status = dsnStatusOf(failureInfo);
    const kind = failureInfo.spam ? 'spam' : status.charAt(0) === '5' ? 'permanent' : 'temporary';
    const { id, signature } = failureInfo.messageRef;
    const reported = typeof this.userDatabase.reportMessageEvent === 'function' &&
      await this.userDatabase.reportMessageEvent(id, {
        ...failureInfo.auth ? { auth: failureInfo.auth } : {},
        ...failureInfo.message && failureInfo.message.date
          ? { date: new Date(failureInfo.message.date).toISOString() } : {},
        ...failureInfo.diagnosticCode ? { diagnostic: failureInfo.diagnosticCode } : {},
        kind,
        ...signature ? { signature } : {},
        status
      });
    return {
      deleteMessage: true,
      performedActions: reported ? [`reported ${kind} bounce of message ${id}`] : [],
      reason: `Bounce of single message ${id}: ${failureInfo.comment}`,
      skipped: false
    };
  }

  async _exceedsTemporaryFailureLimit (failureInfo) {
    const temporaryFailureCount = await this.statsTracker.getTemporaryFailureCount(
      failureInfo.recipient
    );
    return (temporaryFailureCount > this.maxTemporaryFailures) && (this.maxTemporaryFailures > 0);
  }

  async _performAction (failureInfo, statsActions) {
    if (await this._shouldExclude(failureInfo)) {
      const excluded = await this.userDatabase.disableEmailsForAddress(
        failureInfo.recipient, dsnStatusOf(failureInfo), failureInfo.comment, {
          auth: failureInfo.auth,
          date: failureInfo.message && failureInfo.message.date,
          diagnosticCode: failureInfo.diagnosticCode
        }
      );
      if (excluded) {
        statsActions.push('disabled emails (excluded from mailing database)');
      }
      return {
        performedActions: statsActions,
        reason: `Received mail server reply (DSN). Info: ${failureInfo.comment
        }. Address: ${failureInfo.recipient}`,
        skipped: false
      };
    } else {
      return {
        performedActions: statsActions,
        reason: `Received mail server reply (DSN) with temporary failure. Info: ${
          failureInfo.comment}. Address: ${failureInfo.recipient}`,
        skipped: false
      };
    }
  }

  async _shouldExclude (failureInfo) {
    return (failureInfo.status === FailureTypes.INVALID_ADDRESS) || (
      failureInfo.status === FailureTypes.TEMPORARY_FAILURE &&
      (await this._exceedsTemporaryFailureLimit(failureInfo))
    );
  }
}

MailServerMessageHandler.ReplyStatuses = FailureTypes;

module.exports = MailServerMessageHandler;
