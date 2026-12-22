const { extractAuthInfo } = require('./authInfo');
const { findMessageRef } = require('./messageRef');


class FailureInfoParser {
  constructor (dsnParser, specialHeaderParser) {
    this.dsnParser = dsnParser;
    this.specialHeaderParser = specialHeaderParser;
  }

  async extractFailureInfo (message) {
    const failureInfo = (await this.dsnParser.extract(message)) ||
      this.specialHeaderParser.extract(message);
    if (failureInfo) {
      // Копия письма, которую не удалось разобрать, не мешает обработке возврата
      const original = await message.getAdditionalAttachment().catch(() => null);
      failureInfo.auth = extractAuthInfo(original, failureInfo);
      // Возврат одиночного письма eterpost-server: { id, signature }
      failureInfo.messageRef = findMessageRef(message, original);
    }
    return failureInfo;
  }
}

module.exports = FailureInfoParser;
